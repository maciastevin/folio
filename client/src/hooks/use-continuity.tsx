/**
 * ContinuityProvider — connects this device to your other Folio devices.
 *
 * Opens a live event stream (SSE, falling back to polling), keeps this
 * device's presence and activity up to date, and exposes the cross-device
 * actions: shared clipboard, quick share, app relay and mirroring.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { queryClient, deviceHeaders } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import {
  getThisDevice,
  loadSettings,
  saveSettings,
  type ContinuitySettings,
  type ThisDevice,
} from "@/lib/device";
import {
  MAX_SHARE_FILE_BYTES,
  type ClipboardEntry,
  type ContinuityEvent,
  type DeviceActivity,
  type DeviceInfo,
  type MirrorFrame,
  type SharedItem,
} from "@shared/continuity";

export type LinkState = "connecting" | "live" | "polling" | "offline";

type NoteChangeListener = (e: { action: "created" | "updated" | "deleted"; noteId: number; from: string | null }) => void;
type Navigator = (noteId: number, scroll?: number) => void;

interface ContinuityContextValue {
  me: ThisDevice;
  /** This device as the server sees it (name may have been renamed) */
  meInfo: DeviceInfo | null;
  devices: DeviceInfo[];
  others: DeviceInfo[];
  link: LinkState;
  settings: ContinuitySettings;
  updateSettings: (patch: Partial<ContinuitySettings>) => void;
  inbox: SharedItem[];
  clipboard: ClipboardEntry | null;
  /** true when another device is mirroring this one */
  isWatched: boolean;
  mirrorFrames: Record<string, MirrorFrame>;

  renameDevice: (id: string, name: string) => Promise<void>;
  forgetDevice: (id: string) => Promise<void>;
  reportActivity: (a: Omit<DeviceActivity, "updatedAt"> | null) => void;
  publishFrame: (f: Omit<MirrorFrame, "from" | "at">) => void;
  watch: (target: string | null) => void;
  watching: string | null;

  copyToDevices: (text: string, opts?: { silent?: boolean }) => Promise<void>;
  shareText: (text: string, to: string | null, title?: string) => Promise<void>;
  shareNote: (noteId: number, title: string, to: string | null) => Promise<void>;
  shareFiles: (files: File[], to: string | null) => Promise<void>;
  relayNote: (to: string, noteId: number, scroll?: number) => Promise<void>;
  dismissInbox: (id: number) => Promise<void>;
  refreshInbox: () => void;

  subscribeNoteChanges: (fn: NoteChangeListener) => () => void;
  setNavigator: (fn: Navigator | null) => void;
  openNote: (noteId: number, scroll?: number) => void;
  requestNotifications: () => Promise<NotificationPermission | "unsupported">;
  maxFileBytes: number;
  /** where the server keeps data; "temporary" means it will be lost */
  storage: StorageMode | null;
}

export type StorageMode = "postgres" | "embedded" | "temporary";

const Ctx = createContext<ContinuityContextValue | null>(null);

export function useContinuity() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useContinuity must be used inside ContinuityProvider");
  return v;
}

const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: deviceHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.json().catch(() => null);
}

export function ContinuityProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const me = useMemo(() => getThisDevice(), []);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [link, setLink] = useState<LinkState>("connecting");
  const [settings, setSettings] = useState<ContinuitySettings>(loadSettings);
  const [inbox, setInbox] = useState<SharedItem[]>([]);
  const [clipboard, setClipboard] = useState<ClipboardEntry | null>(null);
  const [mirrorFrames, setMirrorFrames] = useState<Record<string, MirrorFrame>>({});
  const [watching, setWatching] = useState<string | null>(null);
  const [registered, setRegistered] = useState(false);
  const [transport, setTransport] = useState<"sse" | "poll">("sse");
  const [maxFileBytes, setMaxFileBytes] = useState(MAX_SHARE_FILE_BYTES);
  const [storage, setStorage] = useState<StorageMode | null>(null);

  const seqRef = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const listenersRef = useRef(new Set<NoteChangeListener>());
  const navigatorRef = useRef<Navigator | null>(null);
  const activityRef = useRef<Omit<DeviceActivity, "updatedAt"> | null>(null);
  const heartbeatTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastClipboardSent = useRef<string>("");

  // ── Notifications ─────────────────────────────────────────────────────────
  const notify = useCallback((title: string, body: string, onClick?: () => void) => {
    if (!settingsRef.current.notifications) return;
    if (!document.hidden) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    try {
      const n = new Notification(title, { body, icon: "/icons/icon-192.png", tag: `folio-${title}` });
      n.onclick = () => {
        window.focus();
        onClick?.();
        n.close();
      };
    } catch {
      // Mobile Chrome only allows notifications from the service worker
      navigator.serviceWorker?.ready
        .then((reg) => reg.showNotification(title, { body, icon: "/icons/icon-192.png", tag: `folio-${title}` }))
        .catch(() => {});
    }
  }, []);

  const requestNotifications = useCallback(async () => {
    if (typeof Notification === "undefined") return "unsupported" as const;
    if (Notification.permission === "default") return Notification.requestPermission();
    return Notification.permission;
  }, []);

  const openNote = useCallback((noteId: number, scroll?: number) => {
    navigatorRef.current?.(noteId, scroll);
  }, []);

  const refreshInbox = useCallback(() => {
    fetch(`/api/continuity/inbox?deviceId=${encodeURIComponent(me.id)}`, { headers: deviceHeaders() })
      .then((r) => (r.ok ? r.json() : []))
      .then((items: SharedItem[]) => setInbox(Array.isArray(items) ? items : []))
      .catch(() => {});
  }, [me.id]);

  // ── Event handling ────────────────────────────────────────────────────────
  const handleEvent = useCallback(
    (event: ContinuityEvent) => {
      const s = settingsRef.current;
      switch (event.type) {
        case "devices":
          setDevices(event.devices);
          break;
        case "note":
          if (!s.liveSync) break;
          queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
          listenersRef.current.forEach((fn) => fn(event));
          break;
        case "notebooks":
          if (!s.liveSync) break;
          queryClient.invalidateQueries({ queryKey: ["/api/notebooks"] });
          queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
          break;
        case "clipboard": {
          setClipboard(event.entry);
          if (!s.clipboard) break;
          const preview = event.entry.text.length > 80 ? event.entry.text.slice(0, 80) + "…" : event.entry.text;
          const copyHere = () =>
            navigator.clipboard
              ?.writeText(event.entry.text)
              .then(() => toast({ title: "Copied to this device" }))
              .catch(() => {});
          toast({
            title: `Copied on ${event.entry.fromName}`,
            description: preview,
            action: (
              <ToastAction altText="Copy here" onClick={copyHere}>
                Copy here
              </ToastAction>
            ),
          });
          notify(`Clipboard from ${event.entry.fromName}`, preview);
          break;
        }
        case "share": {
          if (!s.sharing) break;
          const item = event.item;
          setInbox((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
          const what =
            item.kind === "note" ? `the note "${item.title}"` : item.kind === "file" ? item.title : item.kind === "link" ? "a link" : "some text";
          const open = () => window.dispatchEvent(new CustomEvent("folio:open-devices", { detail: { tab: "share" } }));
          toast({
            title: `${item.fromName} shared ${what}`,
            description: item.kind === "text" || item.kind === "link" ? item.text.slice(0, 100) : undefined,
            action: (
              <ToastAction altText="View" onClick={item.kind === "note" && item.noteId ? () => openNote(item.noteId!) : open}>
                {item.kind === "note" ? "Open" : "View"}
              </ToastAction>
            ),
          });
          notify(`${item.fromName} shared ${what}`, item.text.slice(0, 120), open);
          break;
        }
        case "relay": {
          if (!s.relay) break;
          const go = () => openNote(event.noteId, event.scroll);
          toast({
            title: `${event.fromName} sent you a note`,
            description: "Pick up where you left off.",
            action: (
              <ToastAction altText="Open note" onClick={go}>
                Open
              </ToastAction>
            ),
          });
          notify(`${event.fromName} sent you a note`, "Tap to continue here", go);
          break;
        }
        case "mirror":
          setMirrorFrames((prev) => ({ ...prev, [event.frame.from]: event.frame }));
          break;
      }
    },
    [toast, notify, openNote],
  );

  // ── Register this device ──────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout>;
    const register = async () => {
      try {
        const data = await post("/api/continuity/devices/register", me);
        if (cancelled) return;
        seqRef.current = data.seq ?? 0;
        setDevices(data.devices ?? []);
        if (data.clipboard) setClipboard(data.clipboard);
        if (data.transport === "poll") setTransport("poll");
        if (data.maxFileBytes) setMaxFileBytes(data.maxFileBytes);
        if (data.storage) setStorage(data.storage);
        setRegistered(true);
        refreshInbox();
      } catch {
        if (cancelled) return;
        setLink("offline");
        retry = setTimeout(register, 5000);
      }
    };
    register();
    const onOnline = () => register();
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      clearTimeout(retry);
      window.removeEventListener("online", onOnline);
    };
  }, [me, refreshInbox]);

  // ── Live connection: SSE first, polling as a fallback ────────────────────
  useEffect(() => {
    if (!registered) return;
    let es: EventSource | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let opened = false;
    let failures = 0;

    const startPolling = () => {
      setLink("polling");
      const tick = async () => {
        if (stopped) return;
        try {
          const res = await fetch(
            `/api/continuity/events?deviceId=${encodeURIComponent(me.id)}&after=${seqRef.current}`,
            { headers: deviceHeaders() },
          );
          if (!res.ok) throw new Error(String(res.status));
          const data = await res.json();
          setLink("polling");
          if (data.resync) {
            queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
            queryClient.invalidateQueries({ queryKey: ["/api/notebooks"] });
          }
          for (const e of data.events ?? []) handleEvent(e.event);
          seqRef.current = Math.max(seqRef.current, data.seq ?? 0);
          setDevices(data.devices ?? []);
          for (const f of data.mirrors ?? []) {
            setMirrorFrames((prev) => (prev[f.from]?.at === f.at ? prev : { ...prev, [f.from]: f }));
          }
        } catch {
          setLink(navigator.onLine ? "polling" : "offline");
        }
        if (!stopped) pollTimer = setTimeout(tick, document.hidden ? 8000 : 2000);
      };
      tick();
    };

    const startStream = () => {
      if (typeof EventSource === "undefined") return startPolling();
      es = new EventSource(`/api/continuity/stream?deviceId=${encodeURIComponent(me.id)}&after=${seqRef.current}`);
      es.onopen = () => {
        opened = true;
        failures = 0;
        setLink("live");
      };
      es.onmessage = (msg) => {
        const id = Number(msg.lastEventId);
        if (id) seqRef.current = Math.max(seqRef.current, id);
        try {
          handleEvent(JSON.parse(msg.data));
        } catch {
          /* ignore malformed */
        }
      };
      es.onerror = () => {
        failures++;
        setLink(navigator.onLine ? "connecting" : "offline");
        // Hosts that can't hold a stream open (e.g. serverless) — poll instead.
        if ((!opened && failures >= 2) || failures >= 6) {
          es?.close();
          es = null;
          startPolling();
        }
      };
    };

    if (transport === "poll") startPolling();
    else startStream();
    return () => {
      stopped = true;
      es?.close();
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [registered, transport, me.id, handleEvent]);

  // ── Presence + activity heartbeat ─────────────────────────────────────────
  const sendHeartbeat = useCallback(() => {
    if (!registered) return;
    post(`/api/continuity/devices/${encodeURIComponent(me.id)}/heartbeat`, {
      activity: settingsRef.current.relay ? activityRef.current : null,
    }).catch(() => {});
  }, [registered, me.id]);

  useEffect(() => {
    if (!registered) return;
    sendHeartbeat();
    const t = setInterval(sendHeartbeat, 15_000);
    const onVis = () => !document.hidden && sendHeartbeat();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [registered, sendHeartbeat]);

  const reportActivity = useCallback(
    (a: Omit<DeviceActivity, "updatedAt"> | null) => {
      activityRef.current = a;
      if (heartbeatTimer.current) clearTimeout(heartbeatTimer.current);
      heartbeatTimer.current = setTimeout(sendHeartbeat, 600);
    },
    [sendHeartbeat],
  );

  // ── Mirroring ─────────────────────────────────────────────────────────────
  const meInfo = devices.find((d) => d.id === me.id) ?? null;
  const isWatched = settings.mirroring && (meInfo?.watchedBy.length ?? 0) > 0;

  const publishFrame = useCallback(
    (f: Omit<MirrorFrame, "from" | "at">) => {
      post("/api/continuity/mirror/frame", { ...f, from: me.id }).catch(() => {});
    },
    [me.id],
  );

  useEffect(() => {
    if (!watching) return;
    let alive = true;
    const ping = () =>
      post("/api/continuity/mirror/watch", { viewer: me.id, target: watching, on: true })
        .then((d) => {
          if (alive && d?.frame) setMirrorFrames((prev) => ({ ...prev, [d.frame.from]: d.frame }));
        })
        .catch(() => {});
    ping();
    const t = setInterval(ping, 8000);
    return () => {
      alive = false;
      clearInterval(t);
      post("/api/continuity/mirror/watch", { viewer: me.id, target: watching, on: false }).catch(() => {});
    };
  }, [watching, me.id]);

  // ── Actions ───────────────────────────────────────────────────────────────
  const copyToDevices = useCallback(
    async (text: string, opts?: { silent?: boolean }) => {
      if (!text.trim()) return;
      if (opts?.silent && text === lastClipboardSent.current) return;
      lastClipboardSent.current = text;
      await post("/api/continuity/clipboard", { from: me.id, text });
      if (!opts?.silent) toast({ title: "Copied to your devices" });
    },
    [me.id, toast],
  );

  const shareText = useCallback(
    async (text: string, to: string | null, title?: string) => {
      const kind = isUrl(text) ? "link" : "text";
      await post("/api/continuity/share", { from: me.id, to, kind, text, title: title ?? (kind === "link" ? text : text.slice(0, 60)) });
    },
    [me.id],
  );

  const shareNote = useCallback(
    async (noteId: number, title: string, to: string | null) => {
      await post("/api/continuity/share", { from: me.id, to, kind: "note", noteId, title });
    },
    [me.id],
  );

  const shareFiles = useCallback(
    async (files: File[], to: string | null) => {
      for (const file of files) {
        if (file.size > maxFileBytes) {
          toast({
            title: `${file.name} is too large`,
            description: `Files up to ${Math.round(maxFileBytes / 1024 / 1024)} MB can be shared.`,
            variant: "destructive",
          });
          continue;
        }
        const params = new URLSearchParams({ from: me.id, name: file.name, mime: file.type || "application/octet-stream" });
        if (to) params.set("to", to);
        const res = await fetch(`/api/continuity/share/file?${params}`, {
          method: "POST",
          headers: deviceHeaders({ "Content-Type": "application/octet-stream" }),
          body: file,
        });
        if (!res.ok) throw new Error(`Couldn't send ${file.name}`);
      }
    },
    [me.id, toast, maxFileBytes],
  );

  const relayNote = useCallback(
    async (to: string, noteId: number, scroll = 0) => {
      await post("/api/continuity/relay", { from: me.id, to, noteId, scroll });
    },
    [me.id],
  );

  const dismissInbox = useCallback(
    async (id: number) => {
      setInbox((prev) => prev.filter((i) => i.id !== id));
      await fetch(`/api/continuity/share/${id}?deviceId=${encodeURIComponent(me.id)}`, {
        method: "DELETE",
        headers: deviceHeaders(),
      }).catch(() => {});
    },
    [me.id],
  );

  const renameDevice = useCallback(async (id: string, name: string) => {
    await fetch(`/api/continuity/devices/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: deviceHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ name }),
    });
  }, []);

  const forgetDevice = useCallback(async (id: string) => {
    await fetch(`/api/continuity/devices/${encodeURIComponent(id)}`, { method: "DELETE", headers: deviceHeaders() });
    setDevices((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const updateSettings = useCallback((patch: Partial<ContinuitySettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const subscribeNoteChanges = useCallback((fn: NoteChangeListener) => {
    listenersRef.current.add(fn);
    return () => {
      listenersRef.current.delete(fn);
    };
  }, []);

  const setNavigator = useCallback((fn: Navigator | null) => {
    navigatorRef.current = fn;
  }, []);

  const value: ContinuityContextValue = {
    me,
    meInfo,
    devices,
    others: devices.filter((d) => d.id !== me.id),
    link,
    settings,
    updateSettings,
    inbox,
    clipboard,
    isWatched,
    mirrorFrames,
    renameDevice,
    forgetDevice,
    reportActivity,
    publishFrame,
    watch: setWatching,
    watching,
    copyToDevices,
    shareText,
    shareNote,
    shareFiles,
    relayNote,
    dismissInbox,
    refreshInbox,
    subscribeNoteChanges,
    setNavigator,
    openNote,
    requestNotifications,
    maxFileBytes,
    storage,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
