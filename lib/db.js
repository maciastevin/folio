import { neon } from "@neondatabase/serverless";

let sql = null;
let ready = null;

// Neon connection, created on first use. Vercel's Neon integration sets DATABASE_URL.
export function db() {
  if (!sql) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error("No database URL configured");
    sql = neon(url);
  }
  return sql;
}

// Creates the tables if they don't exist yet. Runs once per server instance.
export function ensureSchema() {
  if (!ready) {
    const s = db();
    ready = (async () => {
      await s`create table if not exists notebooks (
        id text primary key,
        owner_id text not null,
        title text not null,
        created_at bigint not null,
        updated_at bigint not null
      )`;
      await s`create table if not exists pages (
        id text primary key,
        notebook_id text not null references notebooks(id) on delete cascade,
        title text not null,
        position integer not null,
        strokes jsonb not null default '[]'::jsonb,
        show_grid boolean not null default true,
        updated_at bigint not null
      )`;
      await s`create table if not exists shares (
        id text primary key,
        notebook_id text references notebooks(id) on delete cascade,
        page_id text references pages(id) on delete cascade,
        email text not null,
        permission text not null,
        created_at bigint not null
      )`;
      await s`create index if not exists pages_notebook_idx on pages(notebook_id, position)`;
      await s`create index if not exists shares_email_idx on shares(email)`;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
