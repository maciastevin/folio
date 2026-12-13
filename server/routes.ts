import type { Express } from "express";
import { Server } from "http";
import { storage } from "./storage";
import { insertNotebookSchema, insertNoteSchema } from "@shared/schema";
import { registerSyncRoutes } from "./syncRoutes";
import {
  registerContinuityRoutes,
  emitNoteChange,
  emitNotebooksChange,
  deviceFromRequest,
} from "./continuity";

export function registerRoutes(httpServer: Server, app: Express) {
  // ── Notebooks ─────────────────────────────────────────────────────────────
  app.get("/api/notebooks", (_req, res) => {
    res.json(storage.getNotebooks());
  });

  app.post("/api/notebooks", (req, res) => {
    const parsed = insertNotebookSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const notebook = storage.createNotebook(parsed.data);
    emitNotebooksChange(deviceFromRequest(req));
    res.status(201).json(notebook);
  });

  app.patch("/api/notebooks/:id", (req, res) => {
    const id = parseInt(req.params.id);
    const updated = storage.updateNotebook(id, req.body);
    if (!updated) return res.status(404).json({ error: "Not found" });
    emitNotebooksChange(deviceFromRequest(req));
    res.json(updated);
  });

  app.delete("/api/notebooks/:id", (req, res) => {
    storage.deleteNotebook(parseInt(req.params.id));
    emitNotebooksChange(deviceFromRequest(req));
    res.status(204).end();
  });

  // ── Notes ──────────────────────────────────────────────────────────────────
  app.get("/api/notes", (req, res) => {
    const { notebookId, search } = req.query;
    if (search && typeof search === "string" && search.trim()) {
      return res.json(storage.searchNotes(search.trim()));
    }
    if (notebookId === "all") return res.json(storage.getAllNotes());
    if (notebookId === "null") return res.json(storage.getNotesByNotebook(null));
    if (notebookId) return res.json(storage.getNotesByNotebook(parseInt(notebookId as string)));
    res.json(storage.getAllNotes());
  });

  app.get("/api/notes/:id", (req, res) => {
    const note = storage.getNote(parseInt(req.params.id));
    if (!note) return res.status(404).json({ error: "Not found" });
    res.json(note);
  });

  app.post("/api/notes", (req, res) => {
    const parsed = insertNoteSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const note = storage.createNote(parsed.data);
    emitNoteChange("created", note.id, deviceFromRequest(req));
    res.status(201).json(note);
  });

  app.patch("/api/notes/:id", (req, res) => {
    const id = parseInt(req.params.id);
    const updated = storage.updateNote(id, req.body);
    if (!updated) return res.status(404).json({ error: "Not found" });
    emitNoteChange("updated", id, deviceFromRequest(req));
    res.json(updated);
  });

  app.delete("/api/notes/:id", (req, res) => {
    const id = parseInt(req.params.id);
    storage.deleteNote(id);
    emitNoteChange("deleted", id, deviceFromRequest(req));
    res.status(204).end();
  });

  // ── Sync routes ────────────────────────────────────────────────────────────
  registerSyncRoutes(app);

  // ── Continuity (cross-device) ──────────────────────────────────────────────
  registerContinuityRoutes(app);

  return httpServer;
}
