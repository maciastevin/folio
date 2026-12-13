/**
 * Folio Continuity server
 *
 * Keeps track of every device using this Folio server and relays events
 * between them: presence, live note changes, shared clipboard, quick share,
 * app relay (handoff) and note mirroring.
 *
 * Transport: Server-Sent Events (GET /api/continuity/stream) with a polling
 * fallback (GET /api/continuity/events). Both read the same event buffer, so a
 * client that reconnects with its last sequence number misses nothing.
 */
import express, { type Express, type Request, type Response } from "express";
import { sqlite } from "./storage";
import {
  DEVICE_HEADER,
  MAX_SHARE_FILE_BYTES,
  type ClipboardEntry,
  type ContinuityEvent,
  type DeviceActivity,
  type DeviceInfo,
  type DeviceKind,
  type MirrorFrame,
  type SequencedEvent,
  type ShareKind,
  type SharedItem,
} from "@shared/continuity";

const ONLINE_WINDOW_MS = 45_000;
const WATCH_TTL_MS = 20_000;
const BUFFER_SIZE = 500;
const SHARE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

sqlite.exec(`
  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT '',
    last_seen INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS shared_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_device TEXT NOT NULL,
    from_name TEXT NOT NULL,
    to_device TEXT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    note_id INTEGER,
    mime TEXT,
    size INTEGER NOT NULL DEFAULT 0,
    data BLOB,
    dismissed_by TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL
  );
`);

// ── State ─────────────────────────────────────────────────────────────────────

interface DeviceRecord {
  id: string;
  name: string;
  kind: DeviceKind;
  platform: string;
  lastSeen: number;
  activity: DeviceActivity | null;
}

const devices = new Map<string, DeviceRecord>();
for (const row of sqlite.prepare("SELECT * FROM devices").all() as any[]) {
  devices.set(row.id, {
    id: row.id,
    name: row.name,
    kind: row.kind,
    platform: row.platform,
    lastSeen: row.last_seen,
    activity: null,
  });
}

/** target device id → (viewer device id → expiry) */
const watchers = new Map<string, Map<string, number>>();
const latestFrames = new Map<string, MirrorFrame>();
let latestClipboard: ClipboardEntry | null = null;

const buffer: SequencedEvent[] = [];
let seq = 0;

const streams = new Map<string, Set<Response>>();

// ── Helpers ───────────────────────────────────────────────────────────────────

function now() {
  return Date.now();
}

function watchersOf(target: string): string[] {
  const m = watchers.get(target);
  if (!m) return [];
  const t = now();
  return Array.from(m.entries())
    .filter(([, exp]) => exp > t)
    .map(([id]) => id);
}

function isOnline(d: DeviceRecord) {
  return (streams.get(d.id)?.size ?? 0) > 0 || now() - d.lastSeen < ONLINE_WINDOW_MS;
}

function toInfo(d: DeviceRecord): DeviceInfo {
  return {
    id: d.id,
    name: d.name,
    kind: d.kind,
    platform: d.platform,
    lastSeen: d.lastSeen,
    online: isOnline(d),
    activity: d.activity,
    watchedBy: watchersOf(d.id),
  };
}

export function listDevices(): DeviceInfo[] {
  return Array.from(devices.values())
    .map(toInfo)
    .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeen - a.lastSeen);
}

function deviceName(id: string | null | undefined) {
  return (id && devices.get(id)?.name) || "Another device";
}

function persistDevice(d: DeviceRecord) {
  sqlite
    .prepare(
      `INSERT INTO devices (id, name, kind, platform, last_seen) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name, kind=excluded.kind, platform=excluded.platform, last_seen=excluded.last_seen`,
    )
    .run(d.id, d.name, d.kind, d.platform, d.lastSeen);
}

function touch(id: string | null | undefined) {
  if (!id) return;
  const d = devices.get(id);
  if (!d) return;
  const wasOnline = isOnline(d);
  d.lastSeen = now();
  if (!wasOnline) broadcastDevices();
}

/** Who may receive an event. */
function visibleTo(event: ContinuityEvent, deviceId: string): boolean {
  switch (event.type) {
    case "devices":
      return true;
    case "note":
    case "notebooks":
      return event.from !== deviceId;
    case "clipboard":
      return event.entry.from !== deviceId;
    case "share":
      return event.item.fromDevice !== deviceId && (event.item.toDevice === null || event.item.toDevice === deviceId);
    case "relay":
      return event.to === deviceId;
    case "mirror":
      return watchersOf(event.frame.from).includes(deviceId);
  }
}

function writeSse(res: Response, e: SequencedEvent) {
  res.write(`id: ${e.seq}\ndata: ${JSON.stringify(e.event)}\n\n`);
}

/** Emit an event to every connected device that may see it. */
export function emit(event: ContinuityEvent, { buffered = true } = {}) {
  const sequenced: SequencedEvent = { seq: buffered ? ++seq : seq, event };
  if (buffered) {
    buffer.push(sequenced);
    if (buffer.length > BUFFER_SIZE) buffer.splice(0, buffer.length - BUFFER_SIZE);
  }
  streams.forEach((set, deviceId) => {
    if (!visibleTo(event, deviceId)) return;
    set.forEach((res) => writeSse(res, sequenced));
  });
}

function broadcastDevices() {
  emit({ type: "devices", devices: listDevices() });
}

export function emitNoteChange(action: "created" | "updated" | "deleted", noteId: number, from: string | null) {
  touch(from);
  emit({ type: "note", action, noteId, from });
}

export function emitNotebooksChange(from: string | null) {
  touch(from);
  emit({ type: "notebooks", from });
}

export function deviceFromRequest(req: Request): string | null {
  const h = req.headers[DEVICE_HEADER];
  return typeof h === "string" && h ? h : null;
}

function rowToItem(row: any): SharedItem {
  return {
    id: row.id,
    fromDevice: row.from_device,
    fromName: row.from_name,
    toDevice: row.to_device,
    kind: row.kind,
    title: row.title,
    text: row.text,
    noteId: row.note_id,
    mime: row.mime,
    size: row.size,
    createdAt: row.created_at,
  };
}

function insertShare(data: Omit<SharedItem, "id" | "createdAt" | "fromName"> & { data?: Buffer | null }): SharedItem {
  const createdAt = now();
  sqlite.prepare("DELETE FROM shared_items WHERE created_at < ?").run(createdAt - SHARE_RETENTION_MS);
  const info = sqlite
    .prepare(
      `INSERT INTO shared_items (from_device, from_name, to_device, kind, title, text, note_id, mime, size, data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      data.fromDevice,
      deviceName(data.fromDevice),
      data.toDevice,
      data.kind,
      data.title,
      data.text,
      data.noteId,
      data.mime,
      data.size,
      data.data ?? null,
      createdAt,
    );
  const row = sqlite.prepare("SELECT * FROM shared_items WHERE id = ?").get(info.lastInsertRowid);
  const item = rowToItem(row);
  touch(data.fromDevice);
  emit({ type: "share", item });
  return item;
}

function cleanKind(k: unknown): DeviceKind {
  return k === "phone" || k === "tablet" || k === "desktop" ? k : "desktop";
}

function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

// Mark devices offline when they go quiet, and expire stale watchers.
let lastOnlineSnapshot = "";
setInterval(() => {
  const t = now();
  watchers.forEach((m, target) => {
    m.forEach((exp, viewer) => {
      if (exp <= t) m.delete(viewer);
    });
    if (m.size === 0) watchers.delete(target);
  });
  const snapshot = listDevices()
    .map((d) => `${d.id}:${d.online}:${d.watchedBy.join(",")}`)
    .join("|");
  if (snapshot !== lastOnlineSnapshot) {
    lastOnlineSnapshot = snapshot;
    broadcastDevices();
  }
}, 10_000).unref?.();

// ── Routes ────────────────────────────────────────────────────────────────────

export function registerContinuityRoutes(app: Express) {
  // Register (or re-register) this device.
  app.post("/api/continuity/devices/register", (req, res) => {
    const id = str(req.body?.id, 64);
    if (!id) return res.status(400).json({ error: "id required" });
    const existing = devices.get(id);
    const rec: DeviceRecord = {
      id,
      // keep a name the user chose over the auto-detected default
      name: existing?.name || str(req.body?.name, 60) || "Device",
      kind: cleanKind(req.body?.kind),
      platform: str(req.body?.platform, 40),
      lastSeen: now(),
      activity: existing?.activity ?? null,
    };
    devices.set(id, rec);
    persistDevice(rec);
    broadcastDevices();
    res.json({ device: toInfo(rec), devices: listDevices(), seq, clipboard: latestClipboard });
  });

  app.get("/api/continuity/devices", (_req, res) => {
    res.json(listDevices());
  });

  app.patch("/api/continuity/devices/:id", (req, res) => {
    const d = devices.get(req.params.id);
    if (!d) return res.status(404).json({ error: "Unknown device" });
    const name = str(req.body?.name, 60).trim();
    if (name) d.name = name;
    persistDevice(d);
    broadcastDevices();
    res.json(toInfo(d));
  });

  app.delete("/api/continuity/devices/:id", (req, res) => {
    const id = req.params.id;
    devices.delete(id);
    watchers.delete(id);
    latestFrames.delete(id);
    streams.get(id)?.forEach((r) => r.end());
    streams.delete(id);
    sqlite.prepare("DELETE FROM devices WHERE id = ?").run(id);
    broadcastDevices();
    res.status(204).end();
  });

  // Heartbeat + what the device is doing right now (for App Relay).
  app.post("/api/continuity/devices/:id/heartbeat", (req, res) => {
    const d = devices.get(req.params.id);
    if (!d) return res.status(404).json({ error: "Unknown device" });
    const wasOnline = isOnline(d);
    d.lastSeen = now();
    const a = req.body?.activity;
    let changed = !wasOnline;
    if (a !== undefined) {
      const next: DeviceActivity | null =
        a && typeof a === "object"
          ? {
              noteId: typeof a.noteId === "number" ? a.noteId : null,
              noteTitle: typeof a.noteTitle === "string" ? a.noteTitle.slice(0, 200) : null,
              scroll: Math.min(1, Math.max(0, Number(a.scroll) || 0)),
              mode: a.mode === "draw" ? "draw" : "type",
              updatedAt: now(),
            }
          : null;
      const prev = d.activity;
      if (
        prev?.noteId !== next?.noteId ||
        prev?.noteTitle !== next?.noteTitle ||
        prev?.mode !== next?.mode ||
        Math.abs((prev?.scroll ?? 0) - (next?.scroll ?? 0)) > 0.02
      ) {
        changed = true;
      }
      d.activity = next;
    }
    if (changed) broadcastDevices();
    res.json({ ok: true, watchedBy: watchersOf(d.id) });
  });

  // ── Event stream (SSE) ──────────────────────────────────────────────────────
  app.get("/api/continuity/stream", (req, res) => {
    const deviceId = str(req.query.deviceId, 64);
    if (!deviceId) return res.status(400).end();
    const lastId = Number(req.headers["last-event-id"] ?? req.query.after ?? 0) || 0;

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 3000\n\n");

    let set = streams.get(deviceId);
    if (!set) streams.set(deviceId, (set = new Set()));
    set.add(res);
    touch(deviceId);

    // Replay anything missed since the last event this device saw.
    for (const e of buffer) {
      if (e.seq > lastId && visibleTo(e.event, deviceId)) writeSse(res, e);
    }
    // Current mirror frames for anything this device is watching.
    latestFrames.forEach((frame) => {
      if (watchersOf(frame.from).includes(deviceId)) writeSse(res, { seq, event: { type: "mirror", frame } });
    });
    writeSse(res, { seq, event: { type: "devices", devices: listDevices() } });

    const keepAlive = setInterval(() => {
      res.write(`: ping\n\n`);
      const d = devices.get(deviceId);
      if (d) d.lastSeen = now();
    }, 20_000);

    req.on("close", () => {
      clearInterval(keepAlive);
      set!.delete(res);
      if (set!.size === 0) streams.delete(deviceId);
      broadcastDevices();
    });
  });

  // ── Polling fallback ────────────────────────────────────────────────────────
  app.get("/api/continuity/events", (req, res) => {
    const deviceId = str(req.query.deviceId, 64);
    const after = Number(req.query.after) || 0;
    if (!deviceId) return res.status(400).json({ error: "deviceId required" });
    touch(deviceId);
    const events = buffer.filter((e) => e.seq > after && visibleTo(e.event, deviceId));
    const mirrors: MirrorFrame[] = [];
    latestFrames.forEach((frame) => {
      if (watchersOf(frame.from).includes(deviceId)) mirrors.push(frame);
    });
    // If the buffer rolled past the client's cursor, tell it to resync.
    const resync = after > 0 && buffer.length > 0 && buffer[0].seq > after + 1;
    res.json({ seq, events, mirrors, devices: listDevices(), resync });
  });

  // ── Shared clipboard (Content Sync) ─────────────────────────────────────────
  app.get("/api/continuity/clipboard", (_req, res) => {
    res.json(latestClipboard);
  });

  app.post("/api/continuity/clipboard", (req, res) => {
    const from = str(req.body?.from, 64);
    const text = str(req.body?.text, 100_000);
    if (!from || !text) return res.status(400).json({ error: "from and text required" });
    latestClipboard = { from, fromName: deviceName(from), text, at: now() };
    touch(from);
    emit({ type: "clipboard", entry: latestClipboard });
    res.json(latestClipboard);
  });

  // ── Quick Share (Communication Sharing) ─────────────────────────────────────
  app.post("/api/continuity/share", (req, res) => {
    const from = str(req.body?.from, 64);
    const kind = req.body?.kind as ShareKind;
    if (!from || !["text", "link", "note"].includes(kind)) return res.status(400).json({ error: "Invalid share" });
    const toDevice = str(req.body?.to, 64) || null;
    const item = insertShare({
      fromDevice: from,
      toDevice,
      kind,
      title: str(req.body?.title, 300),
      text: str(req.body?.text, 200_000),
      noteId: typeof req.body?.noteId === "number" ? req.body.noteId : null,
      mime: null,
      size: 0,
    });
    res.status(201).json(item);
  });

  app.post(
    "/api/continuity/share/file",
    express.raw({ type: () => true, limit: MAX_SHARE_FILE_BYTES }),
    (req, res) => {
      const from = str(req.query.from, 64);
      const name = str(req.query.name, 300) || "file";
      if (!from || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: "from and file body required" });
      const item = insertShare({
        fromDevice: from,
        toDevice: str(req.query.to, 64) || null,
        kind: "file",
        title: name,
        text: "",
        noteId: null,
        mime: str(req.query.mime, 120) || "application/octet-stream",
        size: req.body.length,
        data: req.body,
      });
      res.status(201).json(item);
    },
  );

  app.get("/api/continuity/inbox", (req, res) => {
    const deviceId = str(req.query.deviceId, 64);
    if (!deviceId) return res.status(400).json({ error: "deviceId required" });
    const rows = sqlite
      .prepare(
        `SELECT id, from_device, from_name, to_device, kind, title, text, note_id, mime, size, created_at, dismissed_by
         FROM shared_items
         WHERE from_device != ? AND (to_device IS NULL OR to_device = ?)
         ORDER BY created_at DESC LIMIT 50`,
      )
      .all(deviceId, deviceId) as any[];
    res.json(
      rows
        .filter((r) => !(JSON.parse(r.dismissed_by || "[]") as string[]).includes(deviceId))
        .map(rowToItem),
    );
  });

  app.get("/api/continuity/share/:id/file", (req, res) => {
    const row = sqlite.prepare("SELECT title, mime, data FROM shared_items WHERE id = ?").get(Number(req.params.id)) as any;
    if (!row?.data) return res.status(404).json({ error: "Not found" });
    res.setHeader("Content-Type", row.mime || "application/octet-stream");
    const inline = req.query.inline === "1";
    res.setHeader(
      "Content-Disposition",
      `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.title || "file")}`,
    );
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(row.data);
  });

  // Dismiss from this device's inbox (other recipients keep it).
  app.delete("/api/continuity/share/:id", (req, res) => {
    const deviceId = str(req.query.deviceId, 64);
    const row = sqlite.prepare("SELECT dismissed_by FROM shared_items WHERE id = ?").get(Number(req.params.id)) as any;
    if (!row) return res.status(204).end();
    const list = new Set<string>(JSON.parse(row.dismissed_by || "[]"));
    if (deviceId) list.add(deviceId);
    sqlite.prepare("UPDATE shared_items SET dismissed_by = ? WHERE id = ?").run(JSON.stringify(Array.from(list)), Number(req.params.id));
    res.status(204).end();
  });

  // ── App Relay ───────────────────────────────────────────────────────────────
  app.post("/api/continuity/relay", (req, res) => {
    const from = str(req.body?.from, 64);
    const to = str(req.body?.to, 64);
    const noteId = Number(req.body?.noteId);
    if (!from || !to || !Number.isFinite(noteId)) return res.status(400).json({ error: "from, to and noteId required" });
    if (!devices.has(to)) return res.status(404).json({ error: "Unknown device" });
    touch(from);
    emit({
      type: "relay",
      from,
      fromName: deviceName(from),
      to,
      noteId,
      scroll: Math.min(1, Math.max(0, Number(req.body?.scroll) || 0)),
    });
    res.json({ ok: true });
  });

  // ── Mirroring ───────────────────────────────────────────────────────────────
  app.post("/api/continuity/mirror/watch", (req, res) => {
    const viewer = str(req.body?.viewer, 64);
    const target = str(req.body?.target, 64);
    if (!viewer || !target) return res.status(400).json({ error: "viewer and target required" });
    let m = watchers.get(target);
    const before = m?.has(viewer) ?? false;
    if (req.body?.on === false) {
      m?.delete(viewer);
    } else {
      if (!m) watchers.set(target, (m = new Map()));
      m.set(viewer, now() + WATCH_TTL_MS);
    }
    const after = watchers.get(target)?.has(viewer) ?? false;
    touch(viewer);
    if (before !== after) broadcastDevices();
    res.json({ frame: after ? latestFrames.get(target) ?? null : null });
  });

  app.post("/api/continuity/mirror/frame", (req, res) => {
    const from = str(req.body?.from, 64);
    if (!from) return res.status(400).json({ error: "from required" });
    const frame: MirrorFrame = {
      from,
      noteId: typeof req.body?.noteId === "number" ? req.body.noteId : null,
      title: str(req.body?.title, 500),
      html: str(req.body?.html, 2_000_000),
      inkStrokes: str(req.body?.inkStrokes, 3_000_000) || "[]",
      scroll: Math.min(1, Math.max(0, Number(req.body?.scroll) || 0)),
      mode: req.body?.mode === "draw" ? "draw" : "type",
      at: now(),
    };
    latestFrames.set(from, frame);
    touch(from);
    emit({ type: "mirror", frame }, { buffered: false });
    res.json({ ok: true, watchedBy: watchersOf(from) });
  });
}
