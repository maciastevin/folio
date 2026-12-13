import { useState } from "react";
import {
  ArrowLeft,
  Cast,
  RefreshCcw,
  Repeat2,
  Share2,
  Bell,
  Check,
  Pencil,
  ClipboardCopy,
  ClipboardPaste,
  ExternalLink,
  Download,
  X,
  FileText,
  Link2,
  Type,
  Paperclip,
  Send,
  ArrowDownToLine,
  Plus,
  Copy,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useContinuity } from "@/hooks/use-continuity";
import { useToast } from "@/hooks/use-toast";
import { formatBytes, timeAgo, type ContinuitySettings } from "@/lib/device";
import type { DeviceInfo, SharedItem } from "@shared/continuity";
import DeviceIcon from "@/components/DeviceIcon";
import type { ShareRequest } from "@/components/ShareDialog";

interface Props {
  onBack: () => void;
  onMirror: (deviceId: string) => void;
  onShare: (req: ShareRequest) => void;
  onSaveAsNote: (title: string, text: string) => void;
}

const FEATURES: { key: keyof ContinuitySettings; title: string; body: string; icon: JSX.Element }[] = [
  {
    key: "mirroring",
    title: "Screen Mirroring",
    body: "Watch the note open on another device, live, ink included.",
    icon: <Cast size={22} />,
  },
  {
    key: "liveSync",
    title: "Content Sync",
    body: "Edits appear on every device as you type.",
    icon: <RefreshCcw size={22} />,
  },
  {
    key: "relay",
    title: "App Relay",
    body: "Pick up on your tablet right where your phone left off.",
    icon: <Repeat2 size={22} />,
  },
  {
    key: "sharing",
    title: "Communication Sharing",
    body: "Quick Share notes, text, links and files between devices.",
    icon: <Share2 size={22} />,
  },
];

export default function DevicesPage({ onBack, onMirror, onShare, onSaveAsNote }: Props) {
  const c = useContinuity();
  const { toast } = useToast();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [clipText, setClipText] = useState("");

  const myName = c.meInfo?.name ?? c.me.name;
  const appUrl = window.location.origin;

  const linkLabel =
    c.link === "live" ? "Connected live" : c.link === "polling" ? "Connected" : c.link === "offline" ? "Offline" : "Connecting…";

  const saveName = async () => {
    if (name.trim()) await c.renameDevice(c.me.id, name.trim());
    setRenaming(false);
  };

  const toggleNotifications = async (on: boolean) => {
    if (on) {
      const p = await c.requestNotifications();
      if (p !== "granted") {
        toast({
          title: p === "unsupported" ? "Notifications aren't supported here" : "Notifications are blocked",
          description: p === "unsupported" ? undefined : "Allow notifications for this site in your browser settings.",
        });
        if (p !== "default") return;
      }
    }
    c.updateSettings({ notifications: on });
  };

  const sendClipboard = async () => {
    let text = clipText;
    if (!text.trim()) {
      try {
        text = await navigator.clipboard.readText();
      } catch {
        toast({ title: "Paste the text into the box first", description: "This browser didn't allow reading the clipboard." });
        return;
      }
    }
    if (!text.trim()) return;
    await c.copyToDevices(text);
    setClipText("");
  };

  const copy = (text: string, what = "Copied") =>
    navigator.clipboard
      ?.writeText(text)
      .then(() => toast({ title: what }))
      .catch(() => toast({ title: "Couldn't copy on this browser", variant: "destructive" }));

  const remoteClip = c.clipboard && c.clipboard.from !== c.me.id ? c.clipboard : null;

  return (
    <div className="devices-page" data-testid="devices-page">
      {/* Header */}
      <div className="devices-header">
        <button className="toolbar-btn compact-btn" onClick={onBack} aria-label="Back" style={{ minHeight: 34, minWidth: 34 }}>
          <ArrowLeft size={16} />
        </button>
        <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "1rem", color: "hsl(var(--ink))" }}>Devices</span>
        <div style={{ flex: 1 }} />
        <span className={`continuity-pill ${c.link === "live" || c.link === "polling" ? "live" : ""}`} data-testid="link-status">
          <span className={`presence-dot inline ${c.link === "live" || c.link === "polling" ? "on" : ""}`} />
          {linkLabel}
        </span>
      </div>

      <div className="devices-body">
        {c.storage === "temporary" && (
          <div className="storage-warning" role="alert" data-testid="storage-warning">
            <strong>Notes aren't being saved permanently.</strong> This server has no database connected, so notes and
            devices are kept in temporary storage and will disappear. Add your Supabase connection string as
            <code> DATABASE_URL</code> in your hosting settings.
          </div>
        )}

        {/* Hero */}
        <section className="devices-hero">
          <h1>Borderless. Barrier-free.</h1>
          <p>
            Folio works across your phone, tablet and computer. Your notes follow you, and you can hand off, mirror and share
            between devices.
          </p>
        </section>

        {/* Features */}
        <section className="feature-grid">
          {FEATURES.map((f) => (
            <label key={f.key} className={`feature-tile ${c.settings[f.key] ? "on" : ""}`} data-testid={`feature-${f.key}`}>
              <div className="feature-top">
                <span className="feature-icon">{f.icon}</span>
                <Switch checked={c.settings[f.key]} onCheckedChange={(v) => c.updateSettings({ [f.key]: v })} aria-label={f.title} />
              </div>
              <span className="feature-title">{f.title}</span>
              <span className="feature-body">{f.body}</span>
            </label>
          ))}
        </section>

        {/* This device */}
        <section className="devices-section">
          <h2>This device</h2>
          <div className="device-row me">
            <span className="device-avatar">
              <DeviceIcon kind={c.me.kind} size={20} />
              <span className={`presence-dot ${c.link !== "offline" ? "on" : ""}`} />
            </span>
            <div className="device-meta">
              {renaming ? (
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    autoFocus
                    className="continuity-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") saveName();
                      if (e.key === "Escape") setRenaming(false);
                    }}
                    data-testid="input-device-name"
                    style={{ padding: "6px 10px" }}
                  />
                  <button className="continuity-btn primary" onClick={saveName} aria-label="Save name">
                    <Check size={13} />
                  </button>
                </div>
              ) : (
                <span className="device-name">
                  {myName}
                  <button className="icon-link" onClick={() => { setName(myName); setRenaming(true); }} aria-label="Rename this device" data-testid="btn-rename-device">
                    <Pencil size={12} />
                  </button>
                </span>
              )}
              <span className="device-sub">{c.me.platform} · {c.me.kind}</span>
            </div>
          </div>
          <label className="setting-row">
            <Bell size={15} />
            <span style={{ flex: 1 }}>
              Notify me when something arrives
              <span className="device-sub" style={{ display: "block" }}>Shows a system notification while Folio is in the background.</span>
            </span>
            <Switch checked={c.settings.notifications} onCheckedChange={toggleNotifications} aria-label="Notifications" />
          </label>
        </section>

        {/* Other devices */}
        <section className="devices-section">
          <h2>Your devices</h2>
          {c.others.length === 0 ? (
            <AddDeviceCard url={appUrl} onCopy={() => copy(appUrl, "Link copied")} />
          ) : (
            <div className="device-list">
              {c.others.map((d) => (
                <DeviceRow
                  key={d.id}
                  d={d}
                  canMirror={d.online}
                  canRelay={c.settings.relay}
                  onMirror={() => onMirror(d.id)}
                  onContinue={() => d.activity?.noteId && c.openNote(d.activity.noteId, d.activity.scroll)}
                  onSend={() => onShare({ to: d.id })}
                  onForget={() => c.forgetDevice(d.id)}
                />
              ))}
              <details className="add-more">
                <summary>
                  <Plus size={13} /> Add another device
                </summary>
                <AddDeviceCard url={appUrl} onCopy={() => copy(appUrl, "Link copied")} />
              </details>
            </div>
          )}
        </section>

        {/* Shared clipboard */}
        <section className="devices-section">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h2>Shared clipboard</h2>
            <Switch checked={c.settings.clipboard} onCheckedChange={(v) => c.updateSettings({ clipboard: v })} aria-label="Shared clipboard" />
          </div>
          {remoteClip && (
            <div className="clip-card" data-testid="clip-remote">
              <span className="device-sub">From {remoteClip.fromName} · {timeAgo(remoteClip.at)}</span>
              <p>{remoteClip.text.length > 280 ? remoteClip.text.slice(0, 280) + "…" : remoteClip.text}</p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button className="continuity-btn" onClick={() => copy(remoteClip.text, "Copied to this device")}>
                  <ClipboardPaste size={13} /> Copy here
                </button>
                <button className="continuity-btn subtle" onClick={() => onSaveAsNote(`From ${remoteClip.fromName}`, remoteClip.text)}>
                  <FileText size={13} /> Save as note
                </button>
              </div>
            </div>
          )}
          <div style={{ display: "flex", gap: 6 }}>
            <textarea
              className="continuity-input"
              rows={2}
              value={clipText}
              onChange={(e) => setClipText(e.target.value)}
              placeholder="Type or paste here, or leave empty to send your clipboard"
              data-testid="input-clipboard"
            />
            <button className="continuity-btn primary" onClick={sendClipboard} data-testid="btn-send-clipboard" style={{ alignSelf: "stretch" }}>
              <ClipboardCopy size={14} /> Copy to all
            </button>
          </div>
          <p className="continuity-hint">Anything you copy inside a note is shared automatically while this is on.</p>
        </section>

        {/* Inbox */}
        <section className="devices-section">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h2>Received</h2>
            <button className="continuity-btn" onClick={() => onShare({})} data-testid="btn-open-share">
              <Send size={13} /> Quick Share
            </button>
          </div>
          {c.inbox.length === 0 ? (
            <p className="continuity-hint">Nothing yet. Things your other devices send you appear here.</p>
          ) : (
            <div className="inbox-list" data-testid="inbox-list">
              {c.inbox.map((item) => (
                <InboxItem
                  key={item.id}
                  item={item}
                  onDismiss={() => c.dismissInbox(item.id)}
                  onCopy={() => copy(item.text)}
                  onOpenNote={() => item.noteId && c.openNote(item.noteId)}
                  onSaveAsNote={() => onSaveAsNote(item.title || `From ${item.fromName}`, item.text)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function DeviceRow({
  d,
  canMirror,
  canRelay,
  onMirror,
  onContinue,
  onSend,
  onForget,
}: {
  d: DeviceInfo;
  canMirror: boolean;
  canRelay: boolean;
  onMirror: () => void;
  onContinue: () => void;
  onSend: () => void;
  onForget: () => void;
}) {
  const a = d.activity;
  const status = d.online
    ? a?.noteId
      ? `${a.mode === "draw" ? "Drawing in" : "Editing"} “${a.noteTitle || "Untitled"}”`
      : "Online"
    : `Last seen ${timeAgo(d.lastSeen)}`;
  return (
    <div className="device-row" data-testid={`device-${d.id}`}>
      <span className="device-avatar">
        <DeviceIcon kind={d.kind} size={20} />
        <span className={`presence-dot ${d.online ? "on" : ""}`} />
      </span>
      <div className="device-meta">
        <span className="device-name">{d.name}</span>
        <span className="device-sub">
          {d.platform} · {status}
        </span>
      </div>
      <div className="device-actions">
        {d.online && canRelay && a?.noteId && (
          <button className="continuity-btn" onClick={onContinue} title="Open the same note here" data-testid={`btn-continue-${d.id}`}>
            <ArrowDownToLine size={13} /> <span className="hide-narrow">Continue</span>
          </button>
        )}
        {canMirror && (
          <button className="continuity-btn" onClick={onMirror} title="Mirror this device" data-testid={`btn-mirror-${d.id}`}>
            <Cast size={13} /> <span className="hide-narrow">Mirror</span>
          </button>
        )}
        <button className="continuity-btn" onClick={onSend} title="Quick Share to this device" data-testid={`btn-send-${d.id}`}>
          <Send size={13} /> <span className="hide-narrow">Send</span>
        </button>
        {!d.online && (
          <button className="icon-link" onClick={onForget} aria-label={`Forget ${d.name}`} title="Forget device">
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

function InboxItem({
  item,
  onDismiss,
  onCopy,
  onOpenNote,
  onSaveAsNote,
}: {
  item: SharedItem;
  onDismiss: () => void;
  onCopy: () => void;
  onOpenNote: () => void;
  onSaveAsNote: () => void;
}) {
  const fileUrl = `/api/continuity/share/${item.id}/file`;
  const isImage = item.kind === "file" && item.mime?.startsWith("image/");
  const icon =
    item.kind === "note" ? <FileText size={15} /> : item.kind === "link" ? <Link2 size={15} /> : item.kind === "file" ? <Paperclip size={15} /> : <Type size={15} />;

  return (
    <div className="inbox-item" data-testid={`inbox-${item.id}`}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <span className="inbox-icon">{icon}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span className="device-sub">
            {item.fromName} · {timeAgo(item.createdAt)}
            {item.kind === "file" ? ` · ${formatBytes(item.size)}` : ""}
          </span>
          {item.kind === "text" ? (
            <p className="inbox-text">{item.text}</p>
          ) : item.kind === "link" ? (
            <a className="inbox-text link" href={item.text} target="_blank" rel="noopener noreferrer">
              {item.text}
            </a>
          ) : (
            <p className="inbox-text strong">{item.title}</p>
          )}
          {isImage && <img src={`${fileUrl}?inline=1`} alt={item.title} className="inbox-image" loading="lazy" />}
        </div>
        <button className="icon-link" onClick={onDismiss} aria-label="Dismiss" data-testid={`btn-dismiss-${item.id}`}>
          <X size={14} />
        </button>
      </div>
      <div className="inbox-actions">
        {item.kind === "note" && (
          <button className="continuity-btn" onClick={onOpenNote}>
            <ExternalLink size={13} /> Open note
          </button>
        )}
        {item.kind === "link" && (
          <a className="continuity-btn" href={item.text} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={13} /> Open link
          </a>
        )}
        {(item.kind === "text" || item.kind === "link") && (
          <>
            <button className="continuity-btn" onClick={onCopy}>
              <Copy size={13} /> Copy
            </button>
            <button className="continuity-btn subtle" onClick={onSaveAsNote}>
              <FileText size={13} /> Save as note
            </button>
          </>
        )}
        {item.kind === "file" && (
          <a className="continuity-btn" href={fileUrl} download={item.title}>
            <Download size={13} /> Download
          </a>
        )}
      </div>
    </div>
  );
}

function AddDeviceCard({ url, onCopy }: { url: string; onCopy: () => void }) {
  return (
    <div className="add-device">
      <p>
        <strong>Add a device:</strong> open this address on your phone, tablet or computer. It joins automatically. Add it to
        your home screen to install Folio as an app.
      </p>
      <div className="url-row">
        <code>{url}</code>
        <button className="continuity-btn" onClick={onCopy}>
          <Copy size={13} /> Copy link
        </button>
      </div>
    </div>
  );
}
