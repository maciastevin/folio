import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { eq, like, or, desc, asc } from "drizzle-orm";
import { notebooks, notes, type Notebook, type Note, type InsertNotebook, type InsertNote } from "@shared/schema";

const sqlite = new Database("data.db");
const db = drizzle(sqlite);

// Run migrations inline
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS notebooks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '📓',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    notebook_id INTEGER REFERENCES notebooks(id),
    title TEXT NOT NULL DEFAULT 'Untitled',
    content TEXT NOT NULL DEFAULT '',
    plain_text TEXT NOT NULL DEFAULT '',
    is_pinned INTEGER NOT NULL DEFAULT 0,
    ink_strokes TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER,
    updated_at INTEGER
  );
`);

// Migration: add ink_strokes column if it doesn't exist
try {
  sqlite.exec(`ALTER TABLE notes ADD COLUMN ink_strokes TEXT NOT NULL DEFAULT '[]'`);
} catch {
  // Column already exists — ignore
}

// Seed default notebook if empty
const existingNotebooks = db.select().from(notebooks).all();
if (existingNotebooks.length === 0) {
  db.insert(notebooks).values({ name: "Quick Notes", emoji: "✏️", sortOrder: 0 }).run();
  db.insert(notebooks).values({ name: "Ideas", emoji: "💡", sortOrder: 1 }).run();
}

export interface IStorage {
  // Notebooks
  getNotebooks(): Notebook[];
  createNotebook(data: InsertNotebook): Notebook;
  updateNotebook(id: number, data: Partial<InsertNotebook>): Notebook | undefined;
  deleteNotebook(id: number): void;

  // Notes
  getNotesByNotebook(notebookId: number | null): Note[];
  getAllNotes(): Note[];
  getNote(id: number): Note | undefined;
  createNote(data: InsertNote): Note;
  updateNote(id: number, data: Partial<InsertNote>): Note | undefined;
  deleteNote(id: number): void;
  searchNotes(query: string): Note[];
}

export const storage: IStorage = {
  getNotebooks() {
    return db.select().from(notebooks).orderBy(asc(notebooks.sortOrder), asc(notebooks.name)).all();
  },

  createNotebook(data) {
    return db.insert(notebooks).values(data).returning().get();
  },

  updateNotebook(id, data) {
    return db.update(notebooks).set(data).where(eq(notebooks.id, id)).returning().get();
  },

  deleteNotebook(id) {
    // Move notes to uncategorized (null notebook)
    db.update(notes).set({ notebookId: null }).where(eq(notes.notebookId, id)).run();
    db.delete(notebooks).where(eq(notebooks.id, id)).run();
  },

  getNotesByNotebook(notebookId) {
    if (notebookId === null) {
      return db.select().from(notes).where(eq(notes.notebookId, null as any)).orderBy(desc(notes.updatedAt)).all();
    }
    return db.select().from(notes).where(eq(notes.notebookId, notebookId)).orderBy(desc(notes.updatedAt)).all();
  },

  getAllNotes() {
    return db.select().from(notes).orderBy(desc(notes.updatedAt)).all();
  },

  getNote(id) {
    return db.select().from(notes).where(eq(notes.id, id)).get();
  },

  createNote(data) {
    const now = new Date();
    return db.insert(notes).values({ ...data, createdAt: now, updatedAt: now }).returning().get();
  },

  updateNote(id, data) {
    const now = new Date();
    return db.update(notes).set({ ...data, updatedAt: now }).where(eq(notes.id, id)).returning().get();
  },

  deleteNote(id) {
    db.delete(notes).where(eq(notes.id, id)).run();
  },

  searchNotes(query) {
    const q = `%${query}%`;
    return db
      .select()
      .from(notes)
      .where(or(like(notes.title, q), like(notes.plainText, q)))
      .orderBy(desc(notes.updatedAt))
      .all();
  },
};
