import type { Express } from "express";
import { Server } from "http";
import { storage, initStorage } from "./storage";
import { storageMode } from "./db";
import { insertNotebookSchema, insertNoteSchema } from "@shared/schema";
import { registerSyncRoutes } from "./syncRoutes";
import {
  registerContinuityRoutes,
  emitNoteChange,
  emitNotebooksChange,
  deviceFromRequest,
} from "./continuity";

export async function registerRoutes(httpServer: Server, app: Express) {
  // Every API call waits for the database (connect + schema) on cold start.
  app.use("/api", async (_req, res, next) => {
    try {
      await initStorage();
      next();
    } catch (err: any) {
      console.error("[folio] database unavailable:", err);
      res.status(503).json({ error: "Database unavailable", detail: err?.message });
    }
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, storage: storageMode() });
  });

  // ── Notebooks ─────────────────────────────────────────────────────────────
  app.get("/api/notebooks", async (_req, res) => {
    res.json(await storage.getNotebooks());
  });

  app.post("/api/notebooks", async (req, res) => {
    const parsed = insertNotebookSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const notebook = await storage.createNotebook(parsed.data);
    await emitNotebooksChange(deviceFromRequest(req));
    res.status(201).json(notebook);
  });

  app.patch("/api/notebooks/:id", async (req, res) => {
    const id = parseInt(req.params.id);
    const updated = await storage.updateNotebook(id, req.body);
    if (!updated) return res.status(404).json({ error: "Not found" });
    await emitNotebooksChange(deviceFromRequest(req));
    res.json(updated);
  });

  app.delete("/api/notebooks/:id", async (req, res) => {
    await storage.deleteNotebook(parseInt(req.params.id));
    await emitNotebooksChange(deviceFromRequest(req));
    res.status(204).end();
  });

  // ── Notes ──────────────────────────────────────────────────────────────────
  app.get("/api/notes", async (req, res) => {
    const { notebookId, search } = req.query;
    if (search && typeof search === "string" && search.trim()) {
      return res.json(await storage.searchNotes(search.trim()));
    }
    if (notebookId === "all") return res.json(await storage.getAllNotes());
    if (notebookId === "null") return res.json(await storage.getNotesByNotebook(null));
    if (notebookId) return res.json(await storage.getNotesByNotebook(parseInt(notebookId as string)));
    res.json(await storage.getAllNotes());
  });

  app.get("/api/notes/:id", async (req, res) => {
    const note = await storage.getNote(parseInt(req.params.id));
    if (!note) return res.status(404).json({ error: "Not found" });
    res.json(note);
  });

  app.post("/api/notes", async (req, res) => {
    const parsed = insertNoteSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const note = await storage.createNote(parsed.data);
    await emitNoteChange("created", note.id, deviceFromRequest(req));
    res.status(201).json(note);
  });

  app.patch("/api/notes/:id", async (req, res) => {
    const id = parseInt(req.params.id);
    const updated = await storage.updateNote(id, req.body);
    if (!updated) return res.status(404).json({ error: "Not found" });
    await emitNoteChange("updated", id, deviceFromRequest(req));
    res.json(updated);
  });

  app.delete("/api/notes/:id", async (req, res) => {
    const id = parseInt(req.params.id);
    await storage.deleteNote(id);
    await emitNoteChange("deleted", id, deviceFromRequest(req));
    res.status(204).end();
  });

  // ── Sync routes ────────────────────────────────────────────────────────────
  registerSyncRoutes(app);

  // ── Continuity (cross-device) ──────────────────────────────────────────────
  registerContinuityRoutes(app);

  return httpServer;
}
