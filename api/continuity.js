import crypto from "node:crypto";
import { db, ensureSchema } from "../lib/db.js";
import { ensureContinuitySchema } from "../lib/continuity.js";
import { getUser } from "../lib/auth.js";

// Working across devices: presence, Continue on, mirroring, Quick Share and a shared clipboard.
// Vercel functions can't hold a connection open, so devices poll `sync` every couple of seconds.

const now = () => Date.now();
const ONLINE_MS = 15000;          // a device that synced this recently counts as online
const WATCH_MS = 8000;            // a mirror viewer has to renew its watch this often
const KEEP_MS = 7 * 24 * 3600e3;  // events and files are kept for a week
const MAX_FILE = 3 * 1024 * 1024; // keeps the upload under Vercel's 4.5 MB request limit
const EVENT_TYPES = new Set(["relay", "share", "clipboard"]);
const KINDS = new Set(["phone", "tablet", "desktop"]);

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const sizeOf = (v) => (v == null ? 0 : JSON.stringify(v).length);

function cleanDevice(d) {
  if (!d || typeof d !== "object") return null;
  const id = str(d.id, 64);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return null;
  return {
    id,
    name: str(d.name, 60).trim() || "Device",
    kind: KINDS.has(d.kind) ? d.kind : "desktop",
    platform: str(d.platform, 40) || "Web",
    features: cleanFeatures(d.features),
  };
}

const FEATURE_KEYS = ["mirroring", "liveSync", "relay", "sharing", "clipboard"];
function cleanFeatures(f) {
  const out = {};
  for (const k of FEATURE_KEYS) out[k] = !(f && f[k] === false);
  return out;
}

function cleanActivity(a) {
  if (!a || typeof a !== "object") return null;
  const out = {
    view: a.view === "page" ? "page" : "home",
    pageId: str(a.pageId, 64) || null,
    pageTitle: str(a.pageTitle, 200),
    notebookTitle: str(a.notebookTitle, 200),
    at: now(),
  };
  if (out.view !== "page") { out.pageId = null; out.pageTitle = ""; out.notebookTitle = ""; }
  return out;
}

const deviceRow = (r, t) => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  platform: r.platform,
  features: cleanFeatures(r.features),
  activity: r.activity || null,
  lastSeen: Number(r.last_seen),
  online: t - Number(r.last_seen) < ONLINE_MS,
});

export default async function handler(req, res) {
  try {
    let user = null;
    try { user = await getUser(req); } catch { user = null; }
    if (!user) return res.status(401).json({ error: "Sign in required" });

    await ensureSchema();
    await ensureContinuitySchema();
    const sql = db();
    const action = String(req.query.action || "");
    const body = req.body || {};
    const uid = user.id;
    const t = now();

    if (req.method === "POST" && action === "sync") {
      const device = cleanDevice(body.device);
      if (!device) return res.status(400).json({ error: "Missing device" });
      const activity = cleanActivity(body.activity);

      await sql`insert into devices (owner_id, id, name, kind, platform, features, activity, last_seen, created_at)
        values (${uid}, ${device.id}, ${device.name}, ${device.kind}, ${device.platform}, ${JSON.stringify(device.features)}::jsonb,
          ${activity ? JSON.stringify(activity) : null}::jsonb, ${t}, ${t})
        on conflict (owner_id, id) do update set name = excluded.name, kind = excluded.kind,
          platform = excluded.platform, features = excluded.features, last_seen = excluded.last_seen,
          -- keep the time the device opened what it has open, so others can tell what's recent
          activity = case
            when devices.activity->>'view' = excluded.activity->>'view'
              and coalesce(devices.activity->>'pageId', '') = coalesce(excluded.activity->>'pageId', '')
            then jsonb_set(excluded.activity, '{at}', coalesce(devices.activity->'at', excluded.activity->'at'))
            else excluded.activity end`;

      // Mirroring: renew this device's watch, or drop it.
      const watching = str(body.watching, 64) || null;
      if (watching && watching !== device.id) {
        await sql`insert into mirror_watchers (owner_id, watcher_id, target_id, expires_at)
          values (${uid}, ${device.id}, ${watching}, ${t + WATCH_MS})
          on conflict (owner_id, watcher_id) do update set target_id = excluded.target_id, expires_at = excluded.expires_at`;
      } else {
        await sql`delete from mirror_watchers where owner_id = ${uid} and watcher_id = ${device.id}`;
      }

      const [watchedRows, maxRows, deviceRows] = await Promise.all([
        sql`select 1 from mirror_watchers where owner_id = ${uid} and target_id = ${device.id} and expires_at > ${t} limit 1`,
        sql`select coalesce(max(seq), 0) as seq from device_events where owner_id = ${uid}`,
        sql`select * from devices where owner_id = ${uid} and last_seen > ${t - 30 * 24 * 3600e3} order by last_seen desc`,
      ]);
      const lastSeq = Number(maxRows[0].seq);

      // The first sync only learns where the stream is; older messages are in the inbox.
      let events = [];
      const after = body.after == null ? null : Number(body.after);
      if (after != null && Number.isFinite(after) && after < lastSeq) {
        const rows = await sql`select seq, from_device, to_device, type, payload, created_at from device_events
          where owner_id = ${uid} and seq > ${after} and seq <= ${lastSeq}
            and from_device <> ${device.id} and (to_device is null or to_device = ${device.id})
          order by seq limit 100`;
        events = rows.map((r) => ({
          seq: Number(r.seq), from: r.from_device, to: r.to_device, type: r.type,
          payload: r.payload, at: Number(r.created_at),
        }));
      }

      let frame = null;
      let mirrorBlocked = false;
      const target = watching ? deviceRows.find((r) => r.id === watching) : null;
      if (target && cleanFeatures(target.features).mirroring === false) mirrorBlocked = true;
      if (watching && !mirrorBlocked) {
        const since = Number(body.frameSince) || 0;
        const rows = await sql`select page_id, title, strokes, show_grid, width, height, updated_at from mirror_frames
          where owner_id = ${uid} and device_id = ${watching} and updated_at > ${since}`;
        if (rows.length) {
          const f = rows[0];
          frame = {
            pageId: f.page_id, title: f.title, strokes: f.strokes, showGrid: f.show_grid,
            width: f.width, height: f.height, updatedAt: Number(f.updated_at),
          };
        }
      }

      // When was the open page last saved? Lets devices pull edits right away instead of waiting.
      let pageUpdatedAt = null;
      const pageId = str(body.pageId, 64);
      if (pageId) {
        const rows = await sql`select p.updated_at from pages p join notebooks n on n.id = p.notebook_id
          where p.id = ${pageId} and (n.owner_id = ${uid} or exists (
            select 1 from shares s where s.email = ${user.email || ""}
              and (s.notebook_id = n.id or s.page_id = p.id)))`;
        if (rows.length) pageUpdatedAt = Number(rows[0].updated_at);
      }

      // Tidy up now and then.
      if (Math.random() < 0.02) {
        await sql`delete from device_events where created_at < ${t - KEEP_MS}`;
        await sql`delete from shared_files where created_at < ${t - KEEP_MS}`;
        await sql`delete from mirror_watchers where expires_at < ${t - 60000}`;
      }

      return res.json({
        now: t,
        lastSeq,
        events,
        devices: deviceRows.map((r) => deviceRow(r, t)),
        watched: watchedRows.length > 0,
        frame,
        mirrorBlocked,
        pageUpdatedAt,
      });
    }

    if (req.method === "POST" && action === "send") {
      const from = str(body.from, 64);
      const to = str(body.to, 64) || null;
      const type = String(body.type || "");
      if (!from || !EVENT_TYPES.has(type)) return res.status(400).json({ error: "Bad message" });
      if (!body.payload || typeof body.payload !== "object") return res.status(400).json({ error: "Bad message" });
      if (sizeOf(body.payload) > 100000) return res.status(413).json({ error: "That's too long to send. Try sharing it as a file." });
      if (to) {
        const rows = await sql`select 1 from devices where owner_id = ${uid} and id = ${to}`;
        if (!rows.length) return res.status(404).json({ error: "That device isn't signed in anymore" });
      }
      const rows = await sql`insert into device_events (owner_id, from_device, to_device, type, payload, created_at)
        values (${uid}, ${from}, ${to}, ${type}, ${JSON.stringify(body.payload)}::jsonb, ${t}) returning seq`;
      return res.json({ seq: Number(rows[0].seq) });
    }

    if (req.method === "POST" && action === "mirror") {
      const device = str(body.device, 64);
      if (!device) return res.status(400).json({ error: "Missing device" });
      const strokes = Array.isArray(body.strokes) ? body.strokes : [];
      await sql`insert into mirror_frames (owner_id, device_id, page_id, title, strokes, show_grid, width, height, updated_at)
        values (${uid}, ${device}, ${str(body.page_id, 64) || null}, ${str(body.title, 200)}, ${JSON.stringify(strokes)}::jsonb,
          ${body.show_grid !== false}, ${Math.round(Number(body.width) || 0)}, ${Math.round(Number(body.height) || 0)}, ${t})
        on conflict (owner_id, device_id) do update set page_id = excluded.page_id, title = excluded.title,
          strokes = excluded.strokes, show_grid = excluded.show_grid, width = excluded.width,
          height = excluded.height, updated_at = excluded.updated_at`;
      return res.json({ updated_at: t });
    }

    if (req.method === "POST" && action === "upload") {
      const name = str(body.name, 200).trim() || "file";
      const mime = str(body.mime, 120) || "application/octet-stream";
      const data = typeof body.data === "string" ? body.data : "";
      const size = Buffer.from(data, "base64").length;
      if (!size) return res.status(400).json({ error: "The file is empty" });
      if (size > MAX_FILE) return res.status(413).json({ error: "Files can be up to 3 MB" });
      const id = "f" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
      await sql`insert into shared_files (id, owner_id, name, mime, size, data, created_at)
        values (${id}, ${uid}, ${name}, ${mime}, ${size}, ${data}, ${t})`;
      return res.json({ id, name, mime, size });
    }

    if (req.method === "GET" && action === "file") {
      const rows = await sql`select name, mime, data from shared_files where id = ${str(req.query.id, 64)} and owner_id = ${uid}`;
      if (!rows.length) return res.status(404).json({ error: "That file is gone. Shared files are kept for a week." });
      const f = rows[0];
      res.setHeader("Content-Type", f.mime);
      res.setHeader("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(f.name));
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(200).send(Buffer.from(f.data, "base64"));
    }

    if (req.method === "GET" && action === "inbox") {
      const me = str(req.query.device, 64);
      const [items, clip] = await Promise.all([
        sql`select seq, from_device, to_device, payload, created_at from device_events
          where owner_id = ${uid} and type = 'share' and created_at > ${t - KEEP_MS}
            and from_device <> ${me} and (to_device is null or to_device = ${me})
          order by seq desc limit 30`,
        sql`select from_device, payload, created_at from device_events
          where owner_id = ${uid} and type = 'clipboard' order by seq desc limit 1`,
      ]);
      return res.json({
        items: items.map((r) => ({ seq: Number(r.seq), from: r.from_device, payload: r.payload, at: Number(r.created_at) })),
        clipboard: clip.length ? { from: clip[0].from_device, text: clip[0].payload.text || "", at: Number(clip[0].created_at) } : null,
      });
    }

    if (req.method === "POST" && action === "forget") {
      const id = str(body.id, 64);
      await sql`delete from devices where owner_id = ${uid} and id = ${id}`;
      await sql`delete from mirror_frames where owner_id = ${uid} and device_id = ${id}`;
      await sql`delete from mirror_watchers where owner_id = ${uid} and (watcher_id = ${id} or target_id = ${id})`;
      return res.json({ ok: true });
    }

    return res.status(404).json({ error: "Unknown action" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Server error" });
  }
}
