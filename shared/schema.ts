import { pgTable, serial, text, integer, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export type SyncProvider = "google" | "onedrive";

export const notebooks = pgTable("notebooks", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  emoji: text("emoji").notNull().default("📓"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).$defaultFn(() => new Date()),
});

export const notes = pgTable("notes", {
  id: serial("id").primaryKey(),
  notebookId: integer("notebook_id").references(() => notebooks.id, { onDelete: "set null" }),
  title: text("title").notNull().default("Untitled"),
  content: text("content").notNull().default(""),
  plainText: text("plain_text").notNull().default(""),
  isPinned: boolean("is_pinned").notNull().default(false),
  inkStrokes: text("ink_strokes").notNull().default("[]"),
  // Cloud sync
  googleFileId: text("google_file_id"),
  onedriveFileId: text("onedrive_file_id"),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  syncStatus: text("sync_status").default("local"), // local | synced | pending | error
  createdAt: timestamp("created_at", { withTimezone: true }).$defaultFn(() => new Date()),
  updatedAt: timestamp("updated_at", { withTimezone: true }).$defaultFn(() => new Date()),
});

// OAuth tokens per provider (one row per provider)
export const syncTokens = pgTable("sync_tokens", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull().unique(), // 'google' | 'onedrive'
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  email: text("email"),
  folderId: text("folder_id"), // cached cloud folder ID
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).$defaultFn(() => new Date()),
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
