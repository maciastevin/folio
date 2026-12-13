import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileText, Paperclip, Send, Type, Users, X, Loader2 } from "lucide-react";
import { useContinuity } from "@/hooks/use-continuity";
import { useToast } from "@/hooks/use-toast";
import { formatBytes } from "@/lib/device";
import DeviceIcon from "./DeviceIcon";

export interface ShareRequest {
  noteId?: number;
  noteTitle?: string;
  text?: string;
  files?: File[];
  /** preselected recipient (device id), null = all devices */
  to?: string | null;
}

type Mode = "note" | "text" | "files";

/**
 * Quick Share — send a note, text, a link or files to one of your devices
 * (or all of them at once).
 */
export default function ShareDialog({
  request,
  onClose,
}: {
  request: ShareRequest | null;
  onClose: () => void;
}) {
  const { others, shareNote, shareText, shareFiles, maxFileBytes } = useContinuity();
  const { toast } = useToast();
  const [to, setTo] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!request) return;
    setText(request.text ?? "");
    setFiles(request.files ?? []);
    setMode(request.files?.length ? "files" : request.noteId ? "note" : "text");
    const firstOnline = others.find((d) => d.online);
    setTo(request.to !== undefined ? request.to : firstOnline?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const targetName = to ? others.find((d) => d.id === to)?.name ?? "device" : "all your devices";

  const canSend =
    !sending &&
    ((mode === "note" && request?.noteId != null) || (mode === "text" && text.trim()) || (mode === "files" && files.length > 0));

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      if (mode === "note" && request?.noteId != null) await shareNote(request.noteId, request.noteTitle ?? "Untitled", to);
      else if (mode === "text") await shareText(text.trim(), to);
      else await shareFiles(files, to);
      toast({ title: `Sent to ${targetName}` });
      onClose();
    } catch (e: any) {
      toast({ title: "Couldn't send", description: e?.message, variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    setFiles((prev) => [...prev, ...Array.from(list)]);
    setMode("files");
  };

  const tabs: { id: Mode; label: string; icon: JSX.Element; show: boolean }[] = [
    { id: "note", label: "This note", icon: <FileText size={13} />, show: request?.noteId != null },
    { id: "text", label: "Text or link", icon: <Type size={13} />, show: true },
    { id: "files", label: "Files", icon: <Paperclip size={13} />, show: true },
  ];

  return (
    <Dialog open={!!request} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        style={{ maxWidth: 460 }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        <DialogHeader>
          <DialogTitle style={{ fontFamily: "var(--font-display)" }}>Quick Share</DialogTitle>
          <DialogDescription>Send to your other devices running Folio.</DialogDescription>
        </DialogHeader>

        {/* Recipients */}
        <div className="share-targets" data-testid="share-targets">
          <button className={`share-target ${to === null ? "selected" : ""}`} onClick={() => setTo(null)}>
            <span className="share-target-icon"><Users size={18} /></span>
            <span>All devices</span>
          </button>
          {others.map((d) => (
            <button
              key={d.id}
              className={`share-target ${to === d.id ? "selected" : ""}`}
              onClick={() => setTo(d.id)}
              data-testid={`share-target-${d.id}`}
            >
              <span className="share-target-icon">
                <DeviceIcon kind={d.kind} size={18} />
                <span className={`presence-dot ${d.online ? "on" : ""}`} />
              </span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 84 }}>{d.name}</span>
            </button>
          ))}
        </div>
        {others.length === 0 && (
          <p className="continuity-hint">
            No other devices yet. Open Folio on your phone, tablet or computer and it will appear here. Anything you send now
            waits in their inbox.
          </p>
        )}

        {/* What to send */}
        <div className="segmented">
          {tabs
            .filter((t) => t.show)
            .map((t) => (
              <button key={t.id} className={mode === t.id ? "active" : ""} onClick={() => setMode(t.id)}>
                {t.icon} {t.label}
              </button>
            ))}
        </div>

        {mode === "note" && (
          <div className="share-preview">
            <FileText size={16} />
            <span>{request?.noteTitle || "Untitled"}</span>
          </div>
        )}

        {mode === "text" && (
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste text or a link…"
            rows={4}
            className="continuity-input"
            data-testid="input-share-text"
          />
        )}

        {mode === "files" && (
          <div className={`dropzone ${dragging ? "dragging" : ""}`} onClick={() => fileInput.current?.click()}>
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => addFiles(e.target.files)} data-testid="input-share-files" />
            {files.length === 0 ? (
              <span>Drop files here or tap to choose · up to {Math.round(maxFileBytes / 1024 / 1024)} MB each</span>
            ) : (
              <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 4 }} onClick={(e) => e.stopPropagation()}>
                {files.map((f, i) => (
                  <div key={i} className="file-row">
                    <Paperclip size={12} />
                    <span className="file-name">{f.name}</span>
                    <span className="file-size">{formatBytes(f.size)}</span>
                    <button aria-label={`Remove ${f.name}`} onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}>
                      <X size={12} />
                    </button>
                  </div>
                ))}
                <button className="continuity-btn subtle" onClick={() => fileInput.current?.click()}>
                  <Paperclip size={12} /> Add more
                </button>
              </div>
            )}
          </div>
        )}

        <button className="continuity-btn primary" disabled={!canSend} onClick={send} data-testid="btn-share-send" style={{ width: "100%", justifyContent: "center", minHeight: 42 }}>
          {sending ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
          Send to {targetName}
        </button>
      </DialogContent>
    </Dialog>
  );
}
