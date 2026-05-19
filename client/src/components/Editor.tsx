import { useEffect, useRef, useCallback, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import CharacterCount from "@tiptap/extension-character-count";
import Underline from "@tiptap/extension-underline";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Highlight from "@tiptap/extension-highlight";
import Typography from "@tiptap/extension-typography";
import Link from "@tiptap/extension-link";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Note, Notebook } from "@shared/schema";
import InkCanvas, { type InkCanvasHandle, type ToolType, type InkStroke } from "./InkCanvas";
import PencilToolbar from "./PencilToolbar";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  List,
  ListOrdered,
  CheckSquare,
  Quote,
  Code2,
  Highlighter,
  Heading1,
  Heading2,
  Heading3,
  PanelLeft,
  Copy,
  FileDown,
  Pin,
  Trash2,
  MoreHorizontal,
  Minus,
  PenLine,
  Check,
  Cloud,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";

interface EditorProps {
  note: Note;
  notebooks: Notebook[];
  onSidebarToggle: () => void;
  sidebarOpen: boolean;
  onDelete: () => void;
  autoFocusTitle?: boolean;
}

// ── Save indicator states ────────────────────────────────────────────────────
type SaveState = "idle" | "saving" | "saved";

export default function Editor({ note, notebooks, onSidebarToggle, sidebarOpen, onDelete, autoFocusTitle }: EditorProps) {
  const { toast } = useToast();
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedFlashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [title, setTitle] = useState(note.title ?? "Untitled");
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const inkCanvasRef = useRef<InkCanvasHandle>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");

  // ── Drawing mode state ────────────────────────────────────────────────────
  const [drawMode, setDrawMode] = useState(false);
  const [inkTool, setInkTool] = useState<ToolType>("pen");
  const [inkColor, setInkColor] = useState("#1a1916");
  const [inkWidth, setInkWidth] = useState(3);
  const [strokeCount, setStrokeCount] = useState(0);

  // ── Auto-focus title on new note ──────────────────────────────────────────
  useEffect(() => {
    if (autoFocusTitle && titleRef.current) {
      setTimeout(() => {
        titleRef.current?.focus();
        titleRef.current?.select();
      }, 80);
    }
  }, [autoFocusTitle]);

  // ── Persistence ───────────────────────────────────────────────────────────
  const saveMutation = useMutation({
    mutationFn: (data: {
      title?: string;
      content?: string;
      plainText?: string;
      isPinned?: boolean;
      inkStrokes?: string;
    }) => apiRequest("PATCH", `/api/notes/${note.id}`, data).then((r) => r.json()),
    onMutate: () => {
      setSaveState("saving");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      setSaveState("saved");
      if (savedFlashTimer.current) clearTimeout(savedFlashTimer.current);
      savedFlashTimer.current = setTimeout(() => setSaveState("idle"), 1800);
    },
    onError: () => {
      setSaveState("idle");
    },
  });

  const scheduleContentSave = useCallback(
    (content: string, plainText: string) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        saveMutation.mutate({ content, plainText });
      }, 800);
    },
    [note.id]
  );

  const saveStrokes = useCallback(
    (strokes: InkStroke[]) => {
      saveMutation.mutate({ inkStrokes: JSON.stringify(strokes) });
    },
    [note.id]
  );

  // Load saved ink strokes when note changes
  useEffect(() => {
    try {
      const saved: InkStroke[] = JSON.parse(note.inkStrokes || "[]");
      if (saved.length > 0) {
        setTimeout(() => {
          inkCanvasRef.current?.loadStrokes(saved);
          setStrokeCount(saved.length);
        }, 100);
      } else {
        inkCanvasRef.current?.clear();
        setStrokeCount(0);
      }
    } catch {
      // invalid JSON, skip
    }
  }, [note.id]);

  // ── Tiptap editor ─────────────────────────────────────────────────────────
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      Underline,
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight.configure({ multicolor: false }),
      Typography,
      Link.configure({ openOnClick: false }),
      Placeholder.configure({
        placeholder: "Start writing…",
        emptyEditorClass: "is-editor-empty",
      }),
      CharacterCount,
    ],
    content: note.content || "",
    onUpdate({ editor }) {
      const html = editor.getHTML();
      const text = editor.getText();
      scheduleContentSave(html, text);
    },
  });

  // Auto-resize title textarea
  const autoResizeTitle = () => {
    const ta = titleRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + "px";
  };

  useEffect(() => { autoResizeTitle(); }, [title]);

  const handleTitleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setTitle(e.target.value);
    autoResizeTitle();
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveMutation.mutate({ title: e.target.value });
    }, 600);
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      editor?.commands.focus("start");
    }
  };

  const wordCount = editor?.storage.characterCount?.words() ?? 0;
  const charCount = editor?.storage.characterCount?.characters() ?? 0;

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;

      // Cmd+S — force save immediately
      if (meta && e.key === "s") {
        e.preventDefault();
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveMutation.mutate({
          title,
          content: editor?.getHTML() ?? "",
          plainText: editor?.getText() ?? "",
        });
        return;
      }

      // D — toggle draw mode (when not typing in an input/editor)
      if (e.key === "d" && !meta && !e.shiftKey) {
        const tag = (e.target as HTMLElement).tagName;
        const isTyping = tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement).isContentEditable;
        if (!isTyping) {
          setDrawMode((v) => !v);
          return;
        }
      }

      // Escape — exit draw mode
      if (e.key === "Escape" && drawMode) {
        setDrawMode(false);
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawMode, editor, title, saveMutation]);

  // ── Ink canvas handlers ────────────────────────────────────────────────────
  const handleStrokesChange = useCallback(
    (strokes: InkStroke[]) => {
      setStrokeCount(strokes.length);
      saveStrokes(strokes);
    },
    [saveStrokes]
  );

  const handleUndo = () => {
    inkCanvasRef.current?.undo();
    setStrokeCount((n) => Math.max(0, n - 1));
  };

  const handleClear = () => {
    inkCanvasRef.current?.clear();
    setStrokeCount(0);
    saveStrokes([]);
    toast({ title: "Ink cleared" });
  };

  const handleExportInk = () => {
    const dataUrl = inkCanvasRef.current?.exportPNG();
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${title || "note"}-ink.png`;
    a.click();
    toast({ title: "Saved as PNG" });
  };

  // ── Toolbar button helper ─────────────────────────────────────────────────
  const ToolbarBtn = ({
    onClick, active, label, children,
  }: { onClick: () => void; active?: boolean; label: string; children: React.ReactNode }) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onMouseDown={(e) => { e.preventDefault(); onClick(); }}
          className={`toolbar-btn compact-btn ${active ? "active" : ""}`}
          aria-label={label}
          style={{ minHeight: 34, minWidth: 34 }}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );

  const handleCopyMarkdown = () => {
    const md = editorToMarkdown(editor?.getHTML() ?? "");
    navigator.clipboard.writeText(`# ${title}\n\n${md}`).then(() => {
      toast({ title: "Copied as Markdown" });
    });
  };

  const handleCopyPlain = () => {
    navigator.clipboard.writeText(`${title}\n\n${editor?.getText() ?? ""}`).then(() => {
      toast({ title: "Copied as plain text" });
    });
  };

  const handleExportText = () => {
    const blob = new Blob([`${title}\n\n${editor?.getText() ?? ""}`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title || "note"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const togglePin = () => saveMutation.mutate({ isPinned: !note.isPinned });
  const notebookName = notebooks.find((nb) => nb.id === note.notebookId);
  const isSynced = !!(note.syncStatus === "synced" && note.syncedAt);

  return (
    <div
      className="editor-root-enter"
      style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}
    >

      {/* ── Top bar ── */}
      <div style={{
        display: "flex", alignItems: "center", gap: 8, padding: "6px 12px",
        borderBottom: "1px solid hsl(var(--border))", flexShrink: 0, minHeight: 48,
        background: "hsl(var(--paper))",
      }}>
        {!sidebarOpen && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button className="toolbar-btn compact-btn" onClick={onSidebarToggle}
                aria-label="Toggle sidebar" data-testid="btn-toggle-sidebar-editor"
                style={{ minHeight: 34, minWidth: 34 }}>
                <PanelLeft size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContent>Show sidebar</TooltipContent>
          </Tooltip>
        )}

        {notebookName && (
          <span style={{ fontFamily: "var(--font-body)", fontSize: "0.78rem", color: "hsl(var(--ink-faint))", marginLeft: 2 }}>
            {notebookName.emoji} {notebookName.name}
          </span>
        )}

        <div style={{ flex: 1 }} />

        {/* ── Save indicator ── */}
        <SaveIndicator state={saveState} />

        {/* Synced badge */}
        {isSynced && saveState === "idle" && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span style={{
                display: "flex", alignItems: "center", gap: 3,
                fontFamily: "var(--font-body)", fontSize: "0.7rem",
                color: "hsl(142 60% 38%)",
              }}>
                <Cloud size={12} />
              </span>
            </TooltipTrigger>
            <TooltipContent>Synced to cloud</TooltipContent>
          </Tooltip>
        )}

        {/* ── Draw mode toggle ── */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={() => setDrawMode((v) => !v)}
              data-testid="btn-draw-mode-toggle"
              aria-label={drawMode ? "Switch to typing" : "Switch to drawing"}
              style={{
                display: "flex", alignItems: "center", gap: 6,
                padding: "5px 10px", borderRadius: 8, minHeight: 34,
                border: "1.5px solid",
                borderColor: drawMode ? "hsl(var(--primary))" : "hsl(var(--border))",
                background: drawMode ? "hsl(var(--primary) / 0.1)" : "transparent",
                color: drawMode ? "hsl(var(--primary))" : "hsl(var(--ink-muted))",
                fontFamily: "var(--font-body)", fontSize: "0.78rem", fontWeight: 500,
                cursor: "pointer", transition: "all 0.15s ease",
              }}
            >
              <PenLine size={14} />
              <span>{drawMode ? "Drawing" : "Draw"}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent>{drawMode ? "Switch to typing (Esc)" : "Switch to drawing (D)"}</TooltipContent>
        </Tooltip>

        {/* Pin */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button className={`toolbar-btn compact-btn ${note.isPinned ? "active" : ""}`}
              onClick={togglePin} aria-label={note.isPinned ? "Unpin" : "Pin note"}
              data-testid="btn-pin-note" style={{ minHeight: 34, minWidth: 34 }}>
              <Pin size={15} />
            </button>
          </TooltipTrigger>
          <TooltipContent>{note.isPinned ? "Unpin" : "Pin"}</TooltipContent>
        </Tooltip>

        {/* More actions */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="toolbar-btn compact-btn" aria-label="More actions"
              data-testid="btn-more-actions" style={{ minHeight: 34, minWidth: 34 }}>
              <MoreHorizontal size={15} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" style={{ minWidth: 190 }}>
            <DropdownMenuItem onClick={handleCopyMarkdown}>
              <Copy size={13} className="mr-2" /> Copy as Markdown
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleCopyPlain}>
              <Copy size={13} className="mr-2" /> Copy as plain text
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleExportText}>
              <FileDown size={13} className="mr-2" /> Export as .txt
            </DropdownMenuItem>
            {strokeCount > 0 && (
              <DropdownMenuItem onClick={handleExportInk}>
                <FileDown size={13} className="mr-2" /> Export ink as PNG
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive" onClick={onDelete}>
              <Trash2 size={13} className="mr-2" /> Delete note
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* ── Pencil toolbar (draw mode only) ── */}
      {drawMode && (
        <PencilToolbar
          tool={inkTool}
          color={inkColor}
          width={inkWidth}
          onToolChange={setInkTool}
          onColorChange={setInkColor}
          onWidthChange={setInkWidth}
          onUndo={handleUndo}
          onClear={handleClear}
          onExport={handleExportInk}
          strokeCount={strokeCount}
        />
      )}

      {/* ── Text formatting toolbar (type mode only) ── */}
      {!drawMode && (
        <div className="editor-toolbar" style={{ position: "relative" }}>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleBold().run()} active={editor?.isActive("bold")} label="Bold (⌘B)">
            <Bold size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleItalic().run()} active={editor?.isActive("italic")} label="Italic (⌘I)">
            <Italic size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleUnderline().run()} active={editor?.isActive("underline")} label="Underline (⌘U)">
            <UnderlineIcon size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleStrike().run()} active={editor?.isActive("strike")} label="Strikethrough">
            <Strikethrough size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleHighlight().run()} active={editor?.isActive("highlight")} label="Highlight">
            <Highlighter size={14} />
          </ToolbarBtn>
          <div className="toolbar-divider" />
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()} active={editor?.isActive("heading", { level: 1 })} label="Heading 1">
            <Heading1 size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()} active={editor?.isActive("heading", { level: 2 })} label="Heading 2">
            <Heading2 size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()} active={editor?.isActive("heading", { level: 3 })} label="Heading 3">
            <Heading3 size={14} />
          </ToolbarBtn>
          <div className="toolbar-divider" />
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleBulletList().run()} active={editor?.isActive("bulletList")} label="Bullet list">
            <List size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleOrderedList().run()} active={editor?.isActive("orderedList")} label="Numbered list">
            <ListOrdered size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleTaskList().run()} active={editor?.isActive("taskList")} label="Task list">
            <CheckSquare size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleBlockquote().run()} active={editor?.isActive("blockquote")} label="Quote">
            <Quote size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().toggleCode().run()} active={editor?.isActive("code")} label="Inline code">
            <Code2 size={14} />
          </ToolbarBtn>
          <ToolbarBtn onClick={() => editor?.chain().focus().setHorizontalRule().run()} active={false} label="Divider">
            <Minus size={14} />
          </ToolbarBtn>
          {/* Right fade mask — affordance for horizontal scroll */}
          <div className="toolbar-fade-mask" aria-hidden="true" />
        </div>
      )}

      {/* ── Editor + Canvas area ── */}
      <div style={{ flex: 1, overflow: "hidden", position: "relative" }}>

        {/* Paper-rule lines in draw mode */}
        {drawMode && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              zIndex: 1,
              backgroundImage: `repeating-linear-gradient(
                transparent,
                transparent 27px,
                hsl(var(--border) / 0.5) 27px,
                hsl(var(--border) / 0.5) 28px
              )`,
              backgroundPositionY: "40px",
            }}
          />
        )}

        {/* Ink canvas — always present but only active in draw mode */}
        <InkCanvas
          ref={inkCanvasRef}
          tool={inkTool}
          color={inkColor}
          width={inkWidth}
          opacity={inkTool === "highlighter" ? 0.38 : 0.92}
          active={drawMode}
          onStrokesChange={handleStrokesChange}
        />

        {/* Draw mode: translucent text layer underneath canvas */}
        <div
          className="tiptap-editor"
          style={{
            opacity: drawMode ? 0.18 : 1,
            pointerEvents: drawMode ? "none" : "auto",
            userSelect: drawMode ? "none" : undefined,
            transition: "opacity 0.2s ease",
            height: "100%",
          }}
        >
          {/* Title */}
          <textarea
            ref={titleRef}
            value={title}
            onChange={handleTitleChange}
            onKeyDown={handleTitleKeyDown}
            placeholder="Untitled"
            className="note-title-input"
            data-testid="input-note-title"
            rows={1}
            style={{ marginBottom: 16, pointerEvents: drawMode ? "none" : "auto" }}
          />

          {/* Body */}
          <EditorContent editor={editor} data-testid="editor-content" />
        </div>
      </div>

      {/* ── Bottom meta bar ── */}
      <div style={{
        display: "flex", alignItems: "center", gap: 16,
        padding: "6px clamp(24px, 5vw, 80px)",
        borderTop: "1px solid hsl(var(--border))",
        flexShrink: 0, background: "hsl(var(--paper))",
      }}>
        {drawMode ? (
          <>
            <span style={{ fontFamily: "var(--font-body)", fontSize: "0.72rem", color: "hsl(var(--primary))", display: "flex", alignItems: "center", gap: 4 }}>
              <PenLine size={11} />
              Drawing mode · Esc to exit
            </span>
            <span style={{ fontFamily: "var(--font-body)", fontSize: "0.72rem", color: "hsl(var(--ink-faint))" }}>
              {strokeCount} stroke{strokeCount !== 1 ? "s" : ""}
            </span>
          </>
        ) : (
          <>
            <span style={{ fontFamily: "var(--font-body)", fontSize: "0.72rem", color: "hsl(var(--ink-faint))" }}>
              {wordCount} word{wordCount !== 1 ? "s" : ""}
            </span>
            <span style={{ fontFamily: "var(--font-body)", fontSize: "0.72rem", color: "hsl(var(--ink-faint))" }}>
              {charCount} char{charCount !== 1 ? "s" : ""}
            </span>
          </>
        )}
        {note.updatedAt && (
          <span style={{ fontFamily: "var(--font-body)", fontSize: "0.72rem", color: "hsl(var(--ink-faint))", marginLeft: "auto" }}>
            {new Date(note.updatedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </span>
        )}
      </div>
    </div>
  );
}

// ── Save indicator component ──────────────────────────────────────────────────
function SaveIndicator({ state }: { state: SaveState }) {
  if (state === "idle") return null;

  if (state === "saving") {
    return (
      <span
        style={{
          display: "flex", alignItems: "center", gap: 5,
          fontFamily: "var(--font-body)", fontSize: "0.72rem",
          color: "hsl(var(--ink-faint))",
          animation: "fadeIn 0.15s ease",
        }}
      >
        <span className="save-dot" />
        Saving
      </span>
    );
  }

  if (state === "saved") {
    return (
      <span
        style={{
          display: "flex", alignItems: "center", gap: 5,
          fontFamily: "var(--font-body)", fontSize: "0.72rem",
          color: "hsl(142 55% 40%)",
          animation: "fadeIn 0.15s ease",
        }}
      >
        <Check size={12} strokeWidth={2.5} />
        Saved
      </span>
    );
  }

  return null;
}

// ── Basic HTML → Markdown ──────────────────────────────────────────────────
function editorToMarkdown(html: string): string {
  return html
    .replace(/<h1[^>]*>(.*?)<\/h1>/gi, "\n# $1\n")
    .replace(/<h2[^>]*>(.*?)<\/h2>/gi, "\n## $1\n")
    .replace(/<h3[^>]*>(.*?)<\/h3>/gi, "\n### $1\n")
    .replace(/<strong[^>]*>(.*?)<\/strong>/gi, "**$1**")
    .replace(/<em[^>]*>(.*?)<\/em>/gi, "*$1*")
    .replace(/<u[^>]*>(.*?)<\/u>/gi, "_$1_")
    .replace(/<s[^>]*>(.*?)<\/s>/gi, "~~$1~~")
    .replace(/<mark[^>]*>(.*?)<\/mark>/gi, "==$1==")
    .replace(/<code[^>]*>(.*?)<\/code>/gi, "`$1`")
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, "> $1")
    .replace(/<li[^>]*>(.*?)<\/li>/gi, "- $1\n")
    .replace(/<p[^>]*>(.*?)<\/p>/gi, "\n$1\n")
    .replace(/<hr[^>]*\/?>/gi, "\n---\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
