import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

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
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()),
});

// Insert schemas
export const insertNotebookSchema = createInsertSchema(notebooks).omit({ id: true, createdAt: true });
export const insertNoteSchema = createInsertSchema(notes).omit({ id: true, createdAt: true, updatedAt: true });

// Types
export type InsertNotebook = z.infer<typeof insertNotebookSchema>;
export type InsertNote = z.infer<typeof insertNoteSchema>;
export type Notebook = typeof notebooks.$inferSelect;
export type Note = typeof notes.$inferSelect;
