/**
 * Database connection.
 *
 *  - DATABASE_URL set (e.g. Supabase): real Postgres, shared by every device and
 *    every server instance. Use Supabase's pooler URL on Vercel.
 *  - Not set: embedded Postgres (PGlite) in ./data/pg for local development.
 *    On Vercel that would live in /tmp and be wiped, so we warn loudly.
 */
import { sql, type SQL } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";

export type StorageMode = "postgres" | "embedded" | "temporary";

// Any drizzle Postgres driver — they share the same query builder.
export type Db = PgDatabase<any, any, any>;

let _db: Db | null = null;
let _mode: StorageMode = "embedded";
let _ready: Promise<void> | null = null;

const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS notebooks (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '📓',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS notes (
    id SERIAL PRIMARY KEY,
    notebook_id INTEGER REFERENCES notebooks(id) ON DELETE SET NULL,
    title TEXT NOT NULL DEFAULT 'Untitled',
    content TEXT NOT NULL DEFAULT '',
    plain_text TEXT NOT NULL DEFAULT '',
    is_pinned BOOLEAN NOT NULL DEFAULT false,
    ink_strokes TEXT NOT NULL DEFAULT '[]',
    google_file_id TEXT,
    onedrive_file_id TEXT,
    synced_at TIMESTAMPTZ,
    sync_status TEXT DEFAULT 'local',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS notes_updated_at_idx ON notes (updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS sync_tokens (
    id SERIAL PRIMARY KEY,
    provider TEXT NOT NULL UNIQUE,
    access_token TEXT NOT NULL,
    refresh_token TEXT,
    expires_at TIMESTAMPTZ,
    email TEXT,
    folder_id TEXT,
    last_sync_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
  )`,
  // ── Continuity (cross-device) ──
  `CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT '',
    last_seen BIGINT NOT NULL,
    activity JSONB
  )`,
  `CREATE TABLE IF NOT EXISTS continuity_events (
    seq BIGSERIAL PRIMARY KEY,
    payload JSONB NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mirror_watchers (
    target TEXT NOT NULL,
    viewer TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    PRIMARY KEY (target, viewer)
  )`,
  `CREATE TABLE IF NOT EXISTS mirror_frames (
    device_id TEXT PRIMARY KEY,
    frame JSONB NOT NULL,
    at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS shared_clipboard (
    id INTEGER PRIMARY KEY DEFAULT 1,
    entry JSONB NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS shared_items (
    id SERIAL PRIMARY KEY,
    from_device TEXT NOT NULL,
    from_name TEXT NOT NULL,
    to_device TEXT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    note_id INTEGER,
    mime TEXT,
    size INTEGER NOT NULL DEFAULT 0,
    data BYTEA,
    dismissed_by JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at BIGINT NOT NULL
  )`,
];

const TABLES = [
  "notebooks",
  "notes",
  "sync_tokens",
  "devices",
  "continuity_events",
  "mirror_watchers",
  "mirror_frames",
  "shared_clipboard",
  "shared_items",
];

async function connect(): Promise<void> {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.SUPABASE_DB_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const client = postgres(url, {
      // Supabase's transaction pooler (port 6543) doesn't support prepared statements
      prepare: false,
      max: process.env.VERCEL ? 1 : 10,
      idle_timeout: 20,
      connect_timeout: 15,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? false : "require",
      onnotice: () => {},
    });
    _db = drizzle(client) as unknown as Db;
    _mode = "postgres";
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const dir = process.env.VERCEL ? "/tmp/folio-pg" : process.env.FOLIO_DATA_DIR || "./data/pg";
    const { mkdirSync } = await import("node:fs");
    mkdirSync(dir, { recursive: true });
    const client = new PGlite(dir);
    _db = drizzle(client) as unknown as Db;
    _mode = process.env.VERCEL ? "temporary" : "embedded";
    if (_mode === "temporary") {
      console.warn(
        "[folio] DATABASE_URL is not set — notes are stored in /tmp and WILL BE LOST. " +
          "Add your Supabase connection string as DATABASE_URL in the Vercel project settings.",
      );
    }
  }

  for (const stmt of SCHEMA) await _db.execute(sql.raw(stmt));
  if (_mode === "postgres") {
    // Lock the tables away from Supabase's public REST API. The server connects
    // as the table owner, which bypasses row-level security.
    for (const t of TABLES) await _db.execute(sql.raw(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`));
  }
}

/** Resolves once the database is connected and the schema exists. */
export function ready(): Promise<void> {
  if (!_ready) {
    _ready = connect().catch((err) => {
      _ready = null; // allow a retry on the next request
      throw err;
    });
  }
  return _ready;
}

export function db(): Db {
  if (!_db) throw new Error("Database not ready — await ready() first");
  return _db;
}

export function storageMode(): StorageMode {
  return _mode;
}

/** Run raw SQL and get rows back, whichever driver is in use. */
export async function rows<T = any>(query: SQL): Promise<T[]> {
  const r: any = await db().execute(query);
  return (Array.isArray(r) ? r : r.rows) as T[];
}
