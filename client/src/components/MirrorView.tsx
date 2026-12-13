import { useEffect, useRef } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Highlight from "@tiptap/extension-highlight";
import Link from "@tiptap/extension-link";
import { Cast, X, ArrowDownToLine, Loader2 } from "lucide-react";
import InkCanvas, { type InkCanvasHandle, type InkStroke } from "./InkCanvas";
import DeviceIcon from "./DeviceIcon";
import { useContinuity } from "@/hooks/use-continuity";

/**
 * Screen Mirroring — a live, read-only view of whatever note another device
 * has open, including handwriting, following its scroll position.
 */
export default function MirrorView({ deviceId, onClose }: { deviceId: string; onClose: () => void }) {
  const { devices, mirrorFrames, watch, openNote } = useContinuity();
  const device = devices.find((d) => d.id === deviceId);
  const frame = mirrorFrames[deviceId];
  const inkRef = useRef<InkCanvasHandle>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    watch(deviceId);
    return () => watch(null);
  }, [deviceId, watch]);

  const editor = useEditor({
    editable: false,
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      Underline,
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight,
      Link.configure({ openOnClick: true }),
    ],
    content: "",
  });

  useEffect(() => {
    if (!frame || !editor) return;
    if (frame.html !== editor.getHTML()) editor.commands.setContent(frame.html || "", { emitUpdate: false });
    try {
      const strokes: InkStroke[] = JSON.parse(frame.inkStrokes || "[]");
      inkRef.current?.loadStrokes(strokes);
    } catch {
      /* ignore */
    }
    const el = scrollRef.current;
    if (el) {
      requestAnimationFrame(() => {
        el.scrollTo({ top: frame.scroll * (el.scrollHeight - el.clientHeight), behavior: "smooth" });
      });
    }
  }, [frame, editor]);

  const offline = device && !device.online;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }} data-testid="mirror-view">
      <div className="mirror-bar">
        <span className="continuity-pill live">
          <Cast size={12} /> Live
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: "var(--font-display)", fontWeight: 600, fontSize: "0.9rem", color: "hsl(var(--ink))", minWidth: 0 }}>
          {device && <DeviceIcon kind={device.kind} size={15} />}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {device?.name ?? "Device"}
          </span>
        </span>
        <div style={{ flex: 1 }} />
        {frame?.noteId != null && (
          <button className="continuity-btn" onClick={() => openNote(frame.noteId!, frame.scroll)} data-testid="btn-mirror-open-here">
            <ArrowDownToLine size={13} /> Open here
          </button>
        )}
        <button className="toolbar-btn compact-btn" onClick={onClose} aria-label="Stop mirroring" data-testid="btn-stop-mirror" style={{ minHeight: 34, minWidth: 34 }}>
          <X size={16} />
        </button>
      </div>

      <div className="mirror-stage">
        <div className={`mirror-screen kind-${device?.kind ?? "desktop"}`}>
          {!frame ? (
            <div className="empty-state">
              {offline ? (
                <p>{device?.name} is offline. Open Folio there to mirror it.</p>
              ) : (
                <>
                  <Loader2 size={22} className="spin" />
                  <p>Waiting for {device?.name ?? "the device"}…</p>
                  <p style={{ fontSize: "0.78rem" }}>Mirroring starts as soon as a note is open there.</p>
                </>
              )}
            </div>
          ) : (
            <div style={{ position: "relative", height: "100%", overflow: "hidden" }}>
              <InkCanvas ref={inkRef} tool="pen" color="#000" width={3} opacity={1} active={false} />
              <div ref={scrollRef} className="tiptap-editor mirror-content">
                <h1 className="note-title-input" style={{ marginBottom: 16 }}>{frame.title || "Untitled"}</h1>
                <EditorContent editor={editor} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
