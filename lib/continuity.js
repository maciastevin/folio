import { db } from "./db.js";

let ready = null;

// Tables for working across devices. Everything is scoped to the signed-in user (owner_id),
// so one person's phone, iPad and laptop see each other and nobody else's.
export function ensureContinuitySchema() {
  if (!ready) {
    const s = db();
    ready = (async () => {
      // Each browser or installed app that signs in is a device.
      await s`create table if not exists devices (
        owner_id text not null,
        id text not null,
        name text not null,
        kind text not null,
        platform text not null,
        activity jsonb,
        last_seen bigint not null,
        created_at bigint not null,
        primary key (owner_id, id)
      )`;
      // Messages between devices: Continue on, Quick Share, clipboard, page saved.
      // to_device null means every device of this user.
      await s`create table if not exists device_events (
        seq bigserial primary key,
        owner_id text not null,
        from_device text not null,
        to_device text,
        type text not null,
        payload jsonb not null,
        created_at bigint not null
      )`;
      // Which features the device has switched on (mirroring, relay, sharing, clipboard).
      await s`alter table devices add column if not exists features jsonb`;
      await s`create index if not exists device_events_owner_idx on device_events (owner_id, seq)`;
      // The latest picture of what a device has open, published only while another device mirrors it.
      await s`create table if not exists mirror_frames (
        owner_id text not null,
        device_id text not null,
        page_id text,
        title text,
        strokes jsonb not null default '[]',
        show_grid boolean not null default true,
        width int not null default 0,
        height int not null default 0,
        updated_at bigint not null,
        primary key (owner_id, device_id)
      )`;
      // Who is mirroring whom. A row expires unless the watcher keeps renewing it.
      await s`create table if not exists mirror_watchers (
        owner_id text not null,
        watcher_id text not null,
        target_id text not null,
        expires_at bigint not null,
        primary key (owner_id, watcher_id)
      )`;
      // Files sent with Quick Share. Kept for a week.
      await s`create table if not exists shared_files (
        id text primary key,
        owner_id text not null,
        name text not null,
        mime text not null,
        size int not null,
        data text not null,
        created_at bigint not null
      )`;
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}
