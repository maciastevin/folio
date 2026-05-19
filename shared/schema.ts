import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export type SyncProvider = "google" | "onedrive";

export const notebooks = sqliteTable("notebooks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  emoji: text("emoji").notNull().default("📓"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()),
});

export const notes = sqliteTable("notes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  notebookId: integer("notebook_id").references(() => notebooks.id),
  title: text("title").notNull().default("Untitled"),
  content: text("content").notNull().default(""),
  plainText: text("plain_text").notNull().default(""),
  isPinned: integer("is_pinned", { mode: "boolean" }).notNull().default(false),
  inkStrokes: text("ink_strokes").notNull().default("[]"),
  // Cloud sync
  googleFileId: text("google_file_id"),
  onedriveFileId: text("onedrive_file_id"),
  syncedAt: integer("synced_at", { mode: "timestamp" }),
  syncStatus: text("sync_status").default("local"), // local | synced | pending | error
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()),
});

// OAuth tokens per provider (one row per provider)
export const syncTokens = sqliteTable("sync_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  provider: text("provider").notNull().unique(), // 'google' | 'onedrive'
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token"),
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  email: text("email"),
  folderId: text("folder_id"), // cached cloud folder ID
  lastSyncAt: integer("last_sync_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()),
});

export const insertSyncTokenSchema = createInsertSchema(syncTokens).omit({ id: true, createdAt: true });
export type InsertSyncToken = z.infer<typeof insertSyncTokenSchema>;
export type SyncToken = typeof syncTokens.$inferSelect;

// Insert schemas
export const insertNotebookSchema = createInsertSchema(notebooks).omit({ id: true, createdAt: true });
export const insertNoteSchema = createInsertSchema(notes).omit({ id: true, createdAt: true, updatedAt: true });

// Types
export type InsertNotebook = z.infer<typeof insertNotebookSchema>;
export type InsertNote = z.infer<typeof insertNoteSchema>;
export type Notebook = typeof notebooks.$inferSelect;
export type Note = typeof notes.$inferSelect;
