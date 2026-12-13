import type { DeviceKind } from "@shared/continuity";

const ID_KEY = "folio-device-id";
const SETTINGS_KEY = "folio-continuity-settings";

export interface ThisDevice {
  id: string;
  name: string;
  kind: DeviceKind;
  platform: string;
}

function randomId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function detectPlatform(): string {
  const ua = navigator.userAgent;
  const touchMac = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  if (/iPad/.test(ua) || touchMac) return "iPadOS";
  if (/iPhone|iPod/.test(ua)) return "iOS";
  if (/Android/.test(ua)) return "Android";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Windows/.test(ua)) return "Windows";
  if (/Mac OS X|Macintosh/.test(ua)) return "macOS";
  if (/Linux/.test(ua)) return "Linux";
  return "Web";
}

export function detectKind(): DeviceKind {
  const ua = navigator.userAgent;
  const platform = detectPlatform();
  if (platform === "iPadOS") return "tablet";
  if (platform === "iOS") return "phone";
  if (platform === "Android") return /Mobile/.test(ua) ? "phone" : "tablet";
  if (/Tablet/.test(ua)) return "tablet";
  // Touch-first browsers with a small screen are phones
  const shortest = Math.min(window.screen.width, window.screen.height);
  if (navigator.maxTouchPoints > 1 && shortest < 600) return "phone";
  return "desktop";
}

function defaultName(kind: DeviceKind, platform: string) {
  if (platform === "iPadOS") return "iPad";
  if (platform === "iOS") return "iPhone";
  if (platform === "Android") return kind === "tablet" ? "Android tablet" : "Android phone";
  if (platform === "Windows") return "Windows PC";
  if (platform === "macOS") return "Mac";
  if (platform === "ChromeOS") return "Chromebook";
  return kind === "desktop" ? "Computer" : kind === "tablet" ? "Tablet" : "Phone";
}

export function getThisDevice(): ThisDevice {
  let id = localStorage.getItem(ID_KEY);
  if (!id) {
    id = randomId();
    localStorage.setItem(ID_KEY, id);
  }
  const kind = detectKind();
  const platform = detectPlatform();
  return { id, kind, platform, name: defaultName(kind, platform) };
}

// ── Feature switches (all on by default) ─────────────────────────────────────

export interface ContinuitySettings {
  /** Content Sync: live note updates between devices */
  liveSync: boolean;
  /** Content Sync: share what you copy in Folio with your other devices */
  clipboard: boolean;
  /** App Relay: offer to continue what another device was doing */
  relay: boolean;
  /** Screen Mirroring: let other devices watch this one */
  mirroring: boolean;
  /** Communication Sharing: receive Quick Share items */
  sharing: boolean;
  /** System notifications when Folio is in the background */
  notifications: boolean;
}

export const DEFAULT_SETTINGS: ContinuitySettings = {
  liveSync: true,
  clipboard: true,
  relay: true,
  mirroring: true,
  sharing: true,
  notifications: true,
};

export function loadSettings(): ContinuitySettings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: ContinuitySettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function timeAgo(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
