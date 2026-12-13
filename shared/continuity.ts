/**
 * Folio Continuity — shared types for cross-device features.
 *
 *  - Content Sync:        live note updates + shared clipboard
 *  - App Relay:           hand off what you're doing to another device
 *  - Screen Mirroring:    watch another device's open note live
 *  - Communication Share: quick-share text, links, notes and files
 */

export type DeviceKind = "phone" | "tablet" | "desktop";

export interface DeviceActivity {
  noteId: number | null;
  noteTitle: string | null;
  /** 0..1 scroll position of the editor */
  scroll: number;
  mode: "type" | "draw";
  updatedAt: number;
}

export interface DeviceInfo {
  id: string;
  name: string;
  kind: DeviceKind;
  platform: string;
  lastSeen: number;
  online: boolean;
  activity: DeviceActivity | null;
  /** device ids currently mirroring this device */
  watchedBy: string[];
}

export interface MirrorFrame {
  from: string;
  noteId: number | null;
  title: string;
  html: string;
  inkStrokes: string;
  scroll: number;
  mode: "type" | "draw";
  at: number;
}

export type ShareKind = "text" | "link" | "note" | "file";

export interface SharedItem {
  id: number;
  fromDevice: string;
  fromName: string;
  /** null = every device */
  toDevice: string | null;
  kind: ShareKind;
  title: string;
  text: string;
  noteId: number | null;
  mime: string | null;
  size: number;
  createdAt: number;
}

export interface ClipboardEntry {
  from: string;
  fromName: string;
  text: string;
  at: number;
}

export type ContinuityEvent =
  | { type: "devices"; devices: DeviceInfo[] }
  | { type: "note"; action: "created" | "updated" | "deleted"; noteId: number; from: string | null }
  | { type: "notebooks"; from: string | null }
  | { type: "clipboard"; entry: ClipboardEntry }
  | { type: "share"; item: SharedItem }
  | { type: "relay"; from: string; fromName: string; to: string; noteId: number; scroll: number }
  | { type: "mirror"; frame: MirrorFrame };

export interface SequencedEvent {
  seq: number;
  event: ContinuityEvent;
}

export const DEVICE_HEADER = "x-folio-device";
export const MAX_SHARE_FILE_BYTES = 25 * 1024 * 1024;
