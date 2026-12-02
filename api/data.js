import crypto from "node:crypto";
import { db, ensureSchema } from "../lib/db.js";
import { getUser } from "../lib/auth.js";

const newId = (prefix) => prefix + crypto.randomUUID().replace(/-/g, "").slice(0, 18);
const now = () => Date.now();
const RANK = { view: 1, edit: 2 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// What this user can do with a notebook or page: "owner", "edit", "view", or null (no access).
async function accessFor(sql, user, { notebookId, pageId }) {
  let nbId = notebookId;
  let ownerId = null;

  if (pageId) {
    const rows = await sql`select p.notebook_id, n.owner_id from pages p
      join notebooks n on n.id = p.notebook_id where p.id = ${pageId}`;
    if (!rows.length) return null;
    nbId = rows[0].notebook_id;
    ownerId = rows[0].owner_id;
  } else if (nbId) {
    const rows = await sql`select owner_id from notebooks where id = ${nbId}`;
    if (!rows.length) return null;
    ownerId = rows[0].owner_id;
  } else {
    return null;
  }

  if (ownerId === user.id) return "owner";
  if (!user.email) return null;

  let best = null;
  const nbShares = await sql`select permission from shares
    where notebook_id = ${nbId} and email = ${user.email}`;
  for (const r of nbShares) if (!best || RANK[r.permission] > RANK[best]) best = r.permission;

  if (pageId) {
    const pageShares = await sql`select permission from shares
      where page_id = ${pageId} and email = ${user.email}`;
    for (const r of pageShares) if (!best || RANK[r.permission] > RANK[best]) best = r.permission;
  }
  return best;
}

const canWrite = (perm) => perm === "owner" || perm === "edit";

export default async function handler(req, res) {
  try {
    let user = null;
    try {
      user = await getUser(req);
    } catch {
      user = null;
    }
    if (!user) return res.status(401).json({ error: "Sign in required" });

    await ensureSchema();
    const sql = db();
    const action = String(req.query.action || "");
    const body = req.body || {};

    if (req.method === "GET") {
      switch (action) {
        case "list": {
          const owned = await sql`select id, title, updated_at from notebooks
            where owner_id = ${user.id} order by updated_at desc`;

          const sharedRows = user.email ? await sql`select n.id, n.title, n.updated_at, s.permission
            from shares s join notebooks n on n.id = s.notebook_id
            where s.email = ${user.email} and n.owner_id <> ${user.id}
            order by n.updated_at desc` : [];
          const nbMap = new Map();
          for (const r of sharedRows) {
            const cur = nbMap.get(r.id);
            if (!cur || RANK[r.permission] > RANK[cur.permission]) {
              nbMap.set(r.id, { id: r.id, title: r.title, permission: r.permission });
            }
          }

          const sharedPages = user.email ? await sql`select p.id, p.title, p.notebook_id,
              n.title as notebook_title, s.permission
            from shares s join pages p on p.id = s.page_id
            join notebooks n on n.id = p.notebook_id
            where s.email = ${user.email} and n.owner_id <> ${user.id}` : [];

          return res.json({
            owned,
            sharedNotebooks: [...nbMap.values()],
            sharedPages,
          });
        }

        case "pages": {
          const notebookId = String(req.query.notebook || "");
          const perm = await accessFor(sql, user, { notebookId });
          if (!perm) return res.status(404).json({ error: "Not found" });
          const [notebook] = await sql`select id, title from notebooks where id = ${notebookId}`;
          const pages = await sql`select id, title, position, show_grid, updated_at from pages
            where notebook_id = ${notebookId} order by position`;
          return res.json({ notebook, permission: perm, pages });
        }

        case "page": {
          const pageId = String(req.query.id || "");
          const perm = await accessFor(sql, user, { pageId });
          if (!perm) return res.status(404).json({ error: "Not found" });
          const [page] = await sql`select p.id, p.title, p.position, p.show_grid, p.strokes,
              p.updated_at, p.notebook_id, n.title as notebook_title
            from pages p join notebooks n on n.id = p.notebook_id where p.id = ${pageId}`;
          return res.json({ page, permission: perm });
        }

        case "shares": {
          const notebookId = req.query.notebook ? String(req.query.notebook) : null;
          const pageId = req.query.page ? String(req.query.page) : null;
          const perm = await accessFor(sql, user, { notebookId, pageId });
          if (perm !== "owner") return res.status(403).json({ error: "Only the owner can see sharing" });
          const rows = notebookId
            ? await sql`select id, email, permission from shares where notebook_id = ${notebookId} order by email`
            : await sql`select id, email, permission from shares where page_id = ${pageId} order by email`;
          return res.json({ shares: rows });
        }

        default:
          return res.status(400).json({ error: "Unknown action" });
      }
    }

    if (req.method === "POST") {
      switch (action) {
        case "createNotebook": {
          const nid = newId("n_");
          const pid = newId("p_");
          const t = now();
          const title = String(body.title || "Untitled notebook").trim().slice(0, 80) || "Untitled notebook";
          await sql`insert into notebooks (id, owner_id, title, created_at, updated_at)
            values (${nid}, ${user.id}, ${title}, ${t}, ${t})`;
          await sql`insert into pages (id, notebook_id, title, position, strokes, show_grid, updated_at)
            values (${pid}, ${nid}, 'Page 1', 0, '[]'::jsonb, true, ${t})`;
          return res.json({ id: nid, firstPageId: pid });
        }

        case "renameNotebook": {
          const id = String(body.id || "");
          if ((await accessFor(sql, user, { notebookId: id })) !== "owner") return res.status(403).json({ error: "Forbidden" });
          const title = String(body.title || "").trim().slice(0, 80);
          if (!title) return res.status(400).json({ error: "Title required" });
          await sql`update notebooks set title = ${title}, updated_at = ${now()} where id = ${id}`;
          return res.json({ ok: true });
        }

        case "deleteNotebook": {
          const id = String(body.id || "");
          if ((await accessFor(sql, user, { notebookId: id })) !== "owner") return res.status(403).json({ error: "Forbidden" });
          await sql`delete from notebooks where id = ${id}`;
          return res.json({ ok: true });
        }

        case "createPage": {
          const notebookId = String(body.notebook_id || "");
          const perm = await accessFor(sql, user, { notebookId });
          if (!canWrite(perm)) return res.status(403).json({ error: "Forbidden" });
          const [{ next }] = await sql`select coalesce(max(position), -1) + 1 as next from pages
            where notebook_id = ${notebookId}`;
          const pid = newId("p_");
          const t = now();
          const title = String(body.title || `Page ${next + 1}`).trim().slice(0, 60) || `Page ${next + 1}`;
          await sql`insert into pages (id, notebook_id, title, position, strokes, show_grid, updated_at)
            values (${pid}, ${notebookId}, ${title}, ${next}, '[]'::jsonb, true, ${t})`;
          await sql`update notebooks set updated_at = ${t} where id = ${notebookId}`;
          return res.json({ id: pid });
        }

        case "renamePage": {
          const id = String(body.id || "");
          const perm = await accessFor(sql, user, { pageId: id });
          if (!canWrite(perm)) return res.status(403).json({ error: "Forbidden" });
          const title = String(body.title || "").trim().slice(0, 60);
          if (!title) return res.status(400).json({ error: "Title required" });
          await sql`update pages set title = ${title}, updated_at = ${now()} where id = ${id}`;
          return res.json({ ok: true });
        }

        case "savePage": {
          const id = String(body.id || "");
          const perm = await accessFor(sql, user, { pageId: id });
          if (!canWrite(perm)) return res.status(403).json({ error: "Forbidden" });
          const title = String(body.title || "Untitled").trim().slice(0, 60) || "Untitled";
          const strokesJson = JSON.stringify(Array.isArray(body.strokes) ? body.strokes : []);
          const showGrid = body.show_grid !== false;
          const t = now();
          await sql`update pages set title = ${title}, strokes = ${strokesJson}::jsonb,
            show_grid = ${showGrid}, updated_at = ${t} where id = ${id}`;
          return res.json({ updated_at: t });
        }

        case "deletePage": {
          const id = String(body.id || "");
          const perm = await accessFor(sql, user, { pageId: id });
          if (perm !== "owner") return res.status(403).json({ error: "Only the owner can delete pages" });
          const [{ notebook_id }] = await sql`select notebook_id from pages where id = ${id}`;
          const [{ count }] = await sql`select count(*)::int as count from pages where notebook_id = ${notebook_id}`;
          if (count <= 1) return res.status(400).json({ error: "A notebook needs at least one page" });
          await sql`delete from pages where id = ${id}`;
          return res.json({ ok: true });
        }

        case "reorder": {
          const notebookId = String(body.notebook_id || "");
          const perm = await accessFor(sql, user, { notebookId });
          if (!canWrite(perm)) return res.status(403).json({ error: "Forbidden" });
          const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
          for (let i = 0; i < ids.length; i++) {
            await sql`update pages set position = ${i} where id = ${ids[i]} and notebook_id = ${notebookId}`;
          }
          return res.json({ ok: true });
        }

        case "share": {
          const notebookId = body.notebook_id ? String(body.notebook_id) : null;
          const pageId = body.page_id ? String(body.page_id) : null;
          const perm = await accessFor(sql, user, { notebookId, pageId });
          if (perm !== "owner") return res.status(403).json({ error: "Only the owner can share" });

          const email = String(body.email || "").trim().toLowerCase();
          if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Enter a valid email" });
          const permission = body.permission === "edit" ? "edit" : "view";
          const t = now();

          if (notebookId) {
            await sql`delete from shares where notebook_id = ${notebookId} and email = ${email}`;
            await sql`insert into shares (id, notebook_id, page_id, email, permission, created_at)
              values (${newId("s_")}, ${notebookId}, null, ${email}, ${permission}, ${t})`;
          } else if (pageId) {
            await sql`delete from shares where page_id = ${pageId} and email = ${email}`;
            await sql`insert into shares (id, notebook_id, page_id, email, permission, created_at)
              values (${newId("s_")}, null, ${pageId}, ${email}, ${permission}, ${t})`;
          } else {
            return res.status(400).json({ error: "Choose a notebook or page" });
          }
          return res.json({ ok: true });
        }

        case "unshare": {
          const id = String(body.id || "");
          const [share] = await sql`select notebook_id, page_id from shares where id = ${id}`;
          if (!share) return res.status(404).json({ error: "Not found" });
          const perm = await accessFor(sql, user, { notebookId: share.notebook_id, pageId: share.page_id });
          if (perm !== "owner") return res.status(403).json({ error: "Only the owner can remove access" });
          await sql`delete from shares where id = ${id}`;
          return res.json({ ok: true });
        }

        default:
          return res.status(400).json({ error: "Unknown action" });
      }
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Server error" });
  }
}
