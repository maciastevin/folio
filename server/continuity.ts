/**
 * Folio Continuity server
 *
 * Tracks every device using this Folio server and relays events between them:
 * presence, live note changes, shared clipboard, quick share, app relay
 * (handoff) and note mirroring.
 *
 * All state lives in Postgres, so it works across many server instances
 * (Vercel functions) as well as a single long-running server.
 *
 * Transport:
 *  - "sse":  one long-running server pushes events instantly over
 *            Server-Sent Events (GET /api/continuity/stream).
 *  - "poll": serverless hosts (Vercel) can't hold streams open or share memory,
 *            so devices poll GET /api/continuity/events every couple of seconds.
 * Both read the same event table, so a reconnecting device misses nothing.
 */
import express, { type Express, type Request, type Response } from "express";
import { sql } from "drizzle-orm";
import { rows, storageMode } from "./db";
import {
  DEVICE_HEADER,
  type ClipboardEntry,
  type ContinuityEvent,
  type DeviceActivity,
  type DeviceInfo,
  type DeviceKind,
  type MirrorFrame,
  type ShareKind,
  type SharedItem,
} from "@shared/continuity";

const SERVERLESS = !!process.env.VERCEL;
export const TRANSPORT: "sse" | "poll" = SERVERLESS ? "poll" : "sse";
// Vercel rejects request bodies over 4.5 MB
export const MAX_FILE_BYTES = SERVERLESS ? 4 * 1024 * 1024 : 25 * 1024 * 1024;

const ONLINE_WINDOW_MS = 45_000;
const TOUCH_THROTTLE_MS = 5_000;
const WATCH_TTL_MS = 20_000;
const EVENT_RETENTION_MS = 15 * 60 * 1000;
const SHARE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// ── Local (this instance) live streams ────────────────────────────────────────
const streams = new Map<string, Set<Response>>();

const now = () => Date.now();
const num = (v: unknown) => Number(v) || 0;
const json = (v: unknown) => sql`${JSON.stringify(v)}::jsonb`;

function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function cleanKind(k: unknown): DeviceKind {
  return k === "phone" || k === "tablet" || k === "desktop" ? k : "desktop";
}

// ── Devices ───────────────────────────────────────────────────────────────────

async function watcherMap(): Promise<Map<string, string[]>> {
  const list = await rows<{ target: string; viewer: string }>(
    sql`SELECT target, viewer FROM mirror_watchers WHERE expires_at > ${now()}`,
  );
  const m = new Map<string, string[]>();
  for (const r of list) m.set(r.target, [...(m.get(r.target) ?? []), r.viewer]);
  return m;
}

async function watchersOf(target: string): Promise<string[]> {
  const list = await rows<{ viewer: string }>(
    sql`SELECT viewer FROM mirror_watchers WHERE target = ${target} AND expires_at > ${now()}`,
  );
  return list.map((r) => r.viewer);
}

export async function listDevices(): Promise<DeviceInfo[]> {
  const [list, watchers] = await Promise.all([
    rows<any>(sql`SELECT id, name, kind, platform, last_seen, activity FROM devices`),
    watcherMap(),
  ]);
  const t = now();
  return list
    .map(
      (d): DeviceInfo => ({
        id: d.id,
        name: d.name,
        kind: cleanKind(d.kind),
        platform: d.platform,
        lastSeen: num(d.last_seen),
        online: (streams.get(d.id)?.size ?? 0) > 0 || t - num(d.last_seen) < ONLINE_WINDOW_MS,
        activity: d.activity ?? null,
        watchedBy: watchers.get(d.id) ?? [],
      }),
    )
    .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeen - a.lastSeen);
}

async function deviceName(id: string | null | undefined) {
  if (!id) return "Another device";
  const [d] = await rows<{ name: string }>(sql`SELECT name FROM devices WHERE id = ${id}`);
  return d?.name || "Another device";
}

/** Mark a device as seen (throttled). Announces it if it just came online. */
async function touch(id: string | null | undefined) {
  if (!id) return;
  const t = now();
  const updated = await rows<{ was: string }>(sql`
    WITH old AS (SELECT last_seen AS was FROM devices WHERE id = ${id})
    UPDATE devices SET last_seen = ${t}
    WHERE id = ${id} AND last_seen < ${t - TOUCH_THROTTLE_MS}
    RETURNING (SELECT was FROM old) AS was`);
  if (updated.length && t - num(updated[0].was) > ONLINE_WINDOW_MS) pushDevices();
}

// ── Events ────────────────────────────────────────────────────────────────────

function visibleTo(event: ContinuityEvent, deviceId: string, watchers?: string[]): boolean {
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
      return !!watchers?.includes(deviceId);
  }
}

function writeSse(res: Response, event: ContinuityEvent, seq?: number) {
  res.write(`${seq ? `id: ${seq}\n` : ""}data: ${JSON.stringify(event)}\n\n`);
}

function pushLocal(event: ContinuityEvent, seq?: number, watchers?: string[]) {
  streams.forEach((set, deviceId) => {
    if (!visibleTo(event, deviceId, watchers)) return;
    set.forEach((res) => writeSse(res, event, seq));
  });
}

/** Store an event for every device to pick up, and push it to live streams. */
async function emit(event: ContinuityEvent) {
  const t = now();
  const [{ seq }] = await rows<{ seq: string }>(
    sql`INSERT INTO continuity_events (payload, created_at) VALUES (${json(event)}, ${t}) RETURNING seq`,
  );
  pushLocal(event, num(seq));
  if (Math.random() < 0.05) {
    rows(sql`DELETE FROM continuity_events WHERE created_at < ${t - EVENT_RETENTION_MS}`).catch(() => {});
  }
}

/** Device list changes go to live streams only; polling clients get the list on every poll. */
function pushDevices() {
  if (streams.size === 0) return;
  listDevices()
    .then((devices) => pushLocal({ type: "devices", devices }))
    .catch(() => {});
}

async function currentSeq(): Promise<number> {
  const [r] = await rows<{ seq: string | null }>(sql`SELECT max(seq) AS seq FROM continuity_events`);
  return num(r?.seq);
}

export async function emitNoteChange(action: "created" | "updated" | "deleted", noteId: number, from: string | null) {
  try {
    await touch(from);
    await emit({ type: "note", action, noteId, from });
  } catch (err) {
    console.error("[continuity] note event failed:", err);
  }
}

export async function emitNotebooksChange(from: string | null) {
  try {
    await touch(from);
    await emit({ type: "notebooks", from });
  } catch (err) {
    console.error("[continuity] notebook event failed:", err);
  }
}

export function deviceFromRequest(req: Request): string | null {
  const h = req.headers[DEVICE_HEADER];
  return typeof h === "string" && h ? h : null;
}

// ── Shared items ──────────────────────────────────────────────────────────────

function rowToItem(row: any): SharedItem {
  return {
    id: num(row.id),
    fromDevice: row.from_device,
    fromName: row.from_name,
    toDevice: row.to_device,
    kind: row.kind,
    title: row.title,
    text: row.text,
    noteId: row.note_id,
    mime: row.mime,
    size: num(row.size),
    createdAt: num(row.created_at),
  };
}

async function insertShare(
  data: Omit<SharedItem, "id" | "createdAt" | "fromName"> & { data?: Buffer | null },
): Promise<SharedItem> {
  const t = now();
  await rows(sql`DELETE FROM shared_items WHERE created_at < ${t - SHARE_RETENTION_MS}`);
  const [row] = await rows(sql`
    INSERT INTO shared_items (from_device, from_name, to_device, kind, title, text, note_id, mime, size, data, created_at)
    VALUES (${data.fromDevice}, ${await deviceName(data.fromDevice)}, ${data.toDevice}, ${data.kind}, ${data.title},
            ${data.text}, ${data.noteId}, ${data.mime}, ${data.size}, ${data.data ?? null}, ${t})
    RETURNING id, from_device, from_name, to_device, kind, title, text, note_id, mime, size, created_at`);
  const item = rowToItem(row);
  await touch(data.fromDevice);
  await emit({ type: "share", item });
  return item;
}

// ── Offline detection for live streams (single long-running server only) ────
if (!SERVERLESS) {
  let last = "";
  setInterval(() => {
    if (streams.size === 0) return;
    listDevices()
      .then((devices) => {
        const snap = devices.map((d) => `${d.id}:${d.online}:${d.watchedBy.join(",")}`).join("|");
        if (snap !== last) {
          last = snap;
          pushLocal({ type: "devices", devices });
        }
      })
      .catch(() => {});
  }, 10_000).unref?.();
}

// ── Routes ────────────────────────────────────────────────────────────────────

export function registerContinuityRoutes(app: Express) {
  // Register (or re-register) this device.
  app.post("/api/continuity/devices/register", async (req, res) => {
    const id = str(req.body?.id, 64);
    if (!id) return res.status(400).json({ error: "id required" });
    // Keep a name the user chose over the auto-detected default.
    await rows(sql`
      INSERT INTO devices (id, name, kind, platform, last_seen)
      VALUES (${id}, ${str(req.body?.name, 60) || "Device"}, ${cleanKind(req.body?.kind)}, ${str(req.body?.platform, 40)}, ${now()})
      ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, platform = excluded.platform, last_seen = excluded.last_seen`);
    const [devices, seq, clip] = await Promise.all([
      listDevices(),
      currentSeq(),
      rows<{ entry: ClipboardEntry }>(sql`SELECT entry FROM shared_clipboard WHERE id = 1`),
    ]);
    pushDevices();
    res.json({
      device: devices.find((d) => d.id === id),
      devices,
      seq,
      clipboard: clip[0]?.entry ?? null,
      transport: TRANSPORT,
      maxFileBytes: MAX_FILE_BYTES,
      storage: storageMode(),
    });
  });

  app.get("/api/continuity/devices", async (_req, res) => {
    res.json(await listDevices());
  });

  app.patch("/api/continuity/devices/:id", async (req, res) => {
    const name = str(req.body?.name, 60).trim();
    const updated = await rows(
      name
        ? sql`UPDATE devices SET name = ${name} WHERE id = ${req.params.id} RETURNING id`
        : sql`SELECT id FROM devices WHERE id = ${req.params.id}`,
    );
    if (!updated.length) return res.status(404).json({ error: "Unknown device" });
    await emit({ type: "devices", devices: await listDevices() });
    res.json({ ok: true });
  });

  app.delete("/api/continuity/devices/:id", async (req, res) => {
    const id = req.params.id;
    await rows(sql`DELETE FROM devices WHERE id = ${id}`);
    await rows(sql`DELETE FROM mirror_watchers WHERE target = ${id} OR viewer = ${id}`);
    await rows(sql`DELETE FROM mirror_frames WHERE device_id = ${id}`);
    streams.get(id)?.forEach((r) => r.end());
    streams.delete(id);
    pushDevices();
    res.status(204).end();
  });

  // Heartbeat + what the device is doing right now (for App Relay).
  app.post("/api/continuity/devices/:id/heartbeat", async (req, res) => {
    const id = req.params.id;
    const [prev] = await rows<any>(sql`SELECT last_seen, activity FROM devices WHERE id = ${id}`);
    if (!prev) return res.status(404).json({ error: "Unknown device" });
    const a = req.body?.activity;
    let activity: DeviceActivity | null = prev.activity ?? null;
    if (a !== undefined) {
      activity =
        a && typeof a === "object"
          ? {
              noteId: typeof a.noteId === "number" ? a.noteId : null,
              noteTitle: typeof a.noteTitle === "string" ? a.noteTitle.slice(0, 200) : null,
              scroll: Math.min(1, Math.max(0, Number(a.scroll) || 0)),
              mode: a.mode === "draw" ? "draw" : "type",
              updatedAt: now(),
            }
          : null;
    }
    const old: DeviceActivity | null = prev.activity ?? null;
    const changed =
      now() - num(prev.last_seen) > ONLINE_WINDOW_MS ||
      old?.noteId !== activity?.noteId ||
      old?.noteTitle !== activity?.noteTitle ||
      old?.mode !== activity?.mode ||
      Math.abs((old?.scroll ?? 0) - (activity?.scroll ?? 0)) > 0.02;
    await rows(sql`UPDATE devices SET last_seen = ${now()}, activity = ${json(activity)} WHERE id = ${id}`);
    if (changed) pushDevices();
    res.json({ ok: true, watchedBy: await watchersOf(id) });
  });

  // ── Live event stream (single long-running server) ─────────────────────────
  app.get("/api/continuity/stream", async (req, res) => {
    const deviceId = str(req.query.deviceId, 64);
    if (!deviceId) return res.status(400).end();
    if (TRANSPORT !== "sse") return res.status(204).end(); // tells the client to poll
    const lastId = num(req.headers["last-event-id"] ?? req.query.after);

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

    // Replay anything missed since the last event this device saw.
    try {
      const missed = await rows<{ seq: string; payload: ContinuityEvent }>(
        sql`SELECT seq, payload FROM continuity_events WHERE seq > ${lastId} ORDER BY seq LIMIT 500`,
      );
      for (const e of missed) if (visibleTo(e.payload, deviceId)) writeSse(res, e.payload, num(e.seq));
      const frames = await rows<{ frame: MirrorFrame }>(sql`
        SELECT f.frame FROM mirror_frames f JOIN mirror_watchers w ON w.target = f.device_id
        WHERE w.viewer = ${deviceId} AND w.expires_at > ${now()}`);
      for (const f of frames) writeSse(res, { type: "mirror", frame: f.frame });
      writeSse(res, { type: "devices", devices: await listDevices() });
    } catch (err) {
      console.error("[continuity] stream replay failed:", err);
    }
    touch(deviceId).catch(() => {});
    pushDevices();

    const keepAlive = setInterval(() => {
      res.write(`: ping\n\n`);
      rows(sql`UPDATE devices SET last_seen = ${now()} WHERE id = ${deviceId}`).catch(() => {});
    }, 20_000);

    req.on("close", () => {
      clearInterval(keepAlive);
      set!.delete(res);
      if (set!.size === 0) streams.delete(deviceId);
      pushDevices();
    });
  });

  // ── Polling (serverless, or when streams aren't available) ────────────────
  app.get("/api/continuity/events", async (req, res) => {
    const deviceId = str(req.query.deviceId, 64);
    const after = num(req.query.after);
    if (!deviceId) return res.status(400).json({ error: "deviceId required" });
    await touch(deviceId);
    const [list, devices, frames, oldest] = await Promise.all([
      rows<{ seq: string; payload: ContinuityEvent }>(
        sql`SELECT seq, payload FROM continuity_events WHERE seq > ${after} ORDER BY seq LIMIT 500`,
      ),
      listDevices(),
      rows<{ frame: MirrorFrame }>(sql`
        SELECT f.frame FROM mirror_frames f JOIN mirror_watchers w ON w.target = f.device_id
        WHERE w.viewer = ${deviceId} AND w.expires_at > ${now()}`),
      rows<{ seq: string | null }>(sql`SELECT min(seq) AS seq FROM continuity_events`),
    ]);
    const events = list
      .filter((e) => visibleTo(e.payload, deviceId))
      .map((e) => ({ seq: num(e.seq), event: e.payload }));
    const seq = list.length ? num(list[list.length - 1].seq) : Math.max(after, await currentSeq());
    // If old events were pruned past the client's cursor, tell it to refetch everything.
    const resync = after > 0 && num(oldest[0]?.seq) > after + 1;
    res.json({ seq, events, mirrors: frames.map((f) => f.frame), devices, resync });
  });

  // ── Shared clipboard (Content Sync) ─────────────────────────────────────────
  app.get("/api/continuity/clipboard", async (_req, res) => {
    const [r] = await rows<{ entry: ClipboardEntry }>(sql`SELECT entry FROM shared_clipboard WHERE id = 1`);
    res.json(r?.entry ?? null);
  });

  app.post("/api/continuity/clipboard", async (req, res) => {
    const from = str(req.body?.from, 64);
    const text = str(req.body?.text, 100_000);
    if (!from || !text) return res.status(400).json({ error: "from and text required" });
    const entry: ClipboardEntry = { from, fromName: await deviceName(from), text, at: now() };
    await rows(sql`
      INSERT INTO shared_clipboard (id, entry) VALUES (1, ${json(entry)})
      ON CONFLICT (id) DO UPDATE SET entry = excluded.entry`);
    await touch(from);
    await emit({ type: "clipboard", entry });
    res.json(entry);
  });

  // ── Quick Share (Communication Sharing) ─────────────────────────────────────
  app.post("/api/continuity/share", async (req, res) => {
    const from = str(req.body?.from, 64);
    const kind = req.body?.kind as ShareKind;
    if (!from || !["text", "link", "note"].includes(kind)) return res.status(400).json({ error: "Invalid share" });
    const item = await insertShare({
      fromDevice: from,
      toDevice: str(req.body?.to, 64) || null,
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
    express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
    async (req, res) => {
      const from = str(req.query.from, 64);
      const name = str(req.query.name, 300) || "file";
      if (!from || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: "from and file body required" });
      const item = await insertShare({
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

  app.get("/api/continuity/inbox", async (req, res) => {
    const deviceId = str(req.query.deviceId, 64);
    if (!deviceId) return res.status(400).json({ error: "deviceId required" });
    const list = await rows(sql`
      SELECT id, from_device, from_name, to_device, kind, title, text, note_id, mime, size, created_at
      FROM shared_items
      WHERE from_device <> ${deviceId}
        AND (to_device IS NULL OR to_device = ${deviceId})
        AND NOT (dismissed_by @> jsonb_build_array(${deviceId}::text))
      ORDER BY created_at DESC LIMIT 50`);
    res.json(list.map(rowToItem));
  });

  app.get("/api/continuity/share/:id/file", async (req, res) => {
    const [row] = await rows<any>(sql`SELECT title, mime, data FROM shared_items WHERE id = ${num(req.params.id)}`);
    if (!row?.data) return res.status(404).json({ error: "Not found" });
    res.setHeader("Content-Type", row.mime || "application/octet-stream");
    const inline = req.query.inline === "1";
    res.setHeader(
      "Content-Disposition",
      `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.title || "file")}`,
    );
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(Buffer.from(row.data));
  });

  // Dismiss from this device's inbox (other recipients keep it).
  app.delete("/api/continuity/share/:id", async (req, res) => {
    const deviceId = str(req.query.deviceId, 64);
    if (deviceId) {
      await rows(sql`
        UPDATE shared_items SET dismissed_by = dismissed_by || jsonb_build_array(${deviceId}::text)
        WHERE id = ${num(req.params.id)} AND NOT (dismissed_by @> jsonb_build_array(${deviceId}::text))`);
    }
    res.status(204).end();
  });

  // ── App Relay ───────────────────────────────────────────────────────────────
  app.post("/api/continuity/relay", async (req, res) => {
    const from = str(req.body?.from, 64);
    const to = str(req.body?.to, 64);
    const noteId = Number(req.body?.noteId);
    if (!from || !to || !Number.isFinite(noteId)) return res.status(400).json({ error: "from, to and noteId required" });
    const [target] = await rows(sql`SELECT id FROM devices WHERE id = ${to}`);
    if (!target) return res.status(404).json({ error: "Unknown device" });
    await touch(from);
    await emit({
      type: "relay",
      from,
      fromName: await deviceName(from),
      to,
      noteId,
      scroll: Math.min(1, Math.max(0, Number(req.body?.scroll) || 0)),
    });
    res.json({ ok: true });
  });

  // ── Mirroring ───────────────────────────────────────────────────────────────
  app.post("/api/continuity/mirror/watch", async (req, res) => {
    const viewer = str(req.body?.viewer, 64);
    const target = str(req.body?.target, 64);
    if (!viewer || !target) return res.status(400).json({ error: "viewer and target required" });
    const before = (await watchersOf(target)).includes(viewer);
    if (req.body?.on === false) {
      await rows(sql`DELETE FROM mirror_watchers WHERE target = ${target} AND viewer = ${viewer}`);
    } else {
      await rows(sql`
        INSERT INTO mirror_watchers (target, viewer, expires_at) VALUES (${target}, ${viewer}, ${now() + WATCH_TTL_MS})
        ON CONFLICT (target, viewer) DO UPDATE SET expires_at = excluded.expires_at`);
    }
    await rows(sql`DELETE FROM mirror_watchers WHERE expires_at < ${now()}`);
    const after = req.body?.on !== false;
    await touch(viewer);
    if (before !== after) pushDevices();
    const [f] = after ? await rows<{ frame: MirrorFrame }>(sql`SELECT frame FROM mirror_frames WHERE device_id = ${target}`) : [];
    res.json({ frame: f?.frame ?? null });
  });

  app.post("/api/continuity/mirror/frame", async (req, res) => {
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
    await rows(sql`
      INSERT INTO mirror_frames (device_id, frame, at) VALUES (${from}, ${json(frame)}, ${frame.at})
      ON CONFLICT (device_id) DO UPDATE SET frame = excluded.frame, at = excluded.at`);
    const watchers = await watchersOf(from);
    pushLocal({ type: "mirror", frame }, undefined, watchers);
    await touch(from);
    res.json({ ok: true, watchedBy: watchers });
  });
}
