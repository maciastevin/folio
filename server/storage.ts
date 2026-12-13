import { eq, ilike, or, desc, asc, isNull, sql } from "drizzle-orm";
import {
  notebooks,
  notes,
  syncTokens,
  type Notebook,
  type Note,
  type InsertNotebook,
  type InsertNote,
  type SyncToken,
  type InsertSyncToken,
} from "@shared/schema";
import { db, ready, rows } from "./db";

let seeded: Promise<void> | null = null;

/** Connect, create tables, and seed the default notebooks on first run. */
export function initStorage(): Promise<void> {
  if (!seeded) {
    seeded = (async () => {
      await ready();
      const [{ count }] = await rows<{ count: string | number }>(sql`SELECT count(*) AS count FROM notebooks`);
      if (Number(count) === 0) {
        await db().insert(notebooks).values([
          { name: "Quick Notes", emoji: "✏️", sortOrder: 0 },
          { name: "Ideas", emoji: "💡", sortOrder: 1 },
        ]);
      }
    })().catch((err) => {
      seeded = null;
      throw err;
    });
  }
  return seeded;
}

/** Drop fields the client must not overwrite (ids, timestamps). */
function clean<T extends Record<string, any>>(data: T): T {
  const { id, createdAt, updatedAt, ...rest } = data as any;
  return rest;
}

export interface IStorage {
  // Notebooks
  getNotebooks(): Promise<Notebook[]>;
  createNotebook(data: InsertNotebook): Promise<Notebook>;
  updateNotebook(id: number, data: Partial<InsertNotebook>): Promise<Notebook | undefined>;
  deleteNotebook(id: number): Promise<void>;

  // Notes
  getNotesByNotebook(notebookId: number | null): Promise<Note[]>;
  getAllNotes(): Promise<Note[]>;
  getNote(id: number): Promise<Note | undefined>;
  createNote(data: InsertNote): Promise<Note>;
  updateNote(id: number, data: Partial<InsertNote>): Promise<Note | undefined>;
  deleteNote(id: number): Promise<void>;
  searchNotes(query: string): Promise<Note[]>;

  // Sync tokens
  getSyncToken(provider: string): Promise<SyncToken | undefined>;
  upsertSyncToken(data: InsertSyncToken): Promise<SyncToken>;
  deleteSyncToken(provider: string): Promise<void>;
  getAllSyncTokens(): Promise<SyncToken[]>;
}

export const storage: IStorage = {
  async getNotebooks() {
    return db().select().from(notebooks).orderBy(asc(notebooks.sortOrder), asc(notebooks.name));
  },

  async createNotebook(data) {
    const [row] = await db().insert(notebooks).values(clean(data)).returning();
    return row;
  },

  async updateNotebook(id, data) {
    const patch = clean(data);
    if (Object.keys(patch).length === 0) return (await db().select().from(notebooks).where(eq(notebooks.id, id)))[0];
    const [row] = await db().update(notebooks).set(patch).where(eq(notebooks.id, id)).returning();
    return row;
  },

  async deleteNotebook(id) {
    // Move notes to uncategorized (null notebook)
    await db().update(notes).set({ notebookId: null }).where(eq(notes.notebookId, id));
    await db().delete(notebooks).where(eq(notebooks.id, id));
  },

  async getNotesByNotebook(notebookId) {
    const where = notebookId === null ? isNull(notes.notebookId) : eq(notes.notebookId, notebookId);
    return db().select().from(notes).where(where).orderBy(desc(notes.updatedAt));
  },

  async getAllNotes() {
    return db().select().from(notes).orderBy(desc(notes.updatedAt));
  },

  async getNote(id) {
    const [row] = await db().select().from(notes).where(eq(notes.id, id));
    return row;
  },

  async createNote(data) {
    const now = new Date();
    const [row] = await db().insert(notes).values({ ...clean(data), createdAt: now, updatedAt: now }).returning();
    return row;
  },

  async updateNote(id, data) {
    const [row] = await db().update(notes).set({ ...clean(data), updatedAt: new Date() }).where(eq(notes.id, id)).returning();
    return row;
  },

  async deleteNote(id) {
    await db().delete(notes).where(eq(notes.id, id));
  },

  async searchNotes(query) {
    const q = `%${query.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
    return db()
      .select()
      .from(notes)
      .where(or(ilike(notes.title, q), ilike(notes.plainText, q)))
      .orderBy(desc(notes.updatedAt));
  },

  async getSyncToken(provider) {
    const [row] = await db().select().from(syncTokens).where(eq(syncTokens.provider, provider));
    return row;
  },

  async upsertSyncToken(data) {
    const values = clean(data);
    const [row] = await db()
      .insert(syncTokens)
      .values(values)
      .onConflictDoUpdate({ target: syncTokens.provider, set: values })
      .returning();
    return row;
  },

  async deleteSyncToken(provider) {
    await db().delete(syncTokens).where(eq(syncTokens.provider, provider));
  },

  async getAllSyncTokens() {
    return db().select().from(syncTokens);
  },
};
