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
  Link2,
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
}

export default function Editor({ note, notebooks, onSidebarToggle, sidebarOpen, onDelete }: EditorProps) {
  const { toast } = useToast();
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [title, setTitle] = useState(note.title ?? "Untitled");
  const titleRef = useRef<HTMLTextAreaElement>(null);

  const saveMutation = useMutation({
    mutationFn: (data: { title?: string; content?: string; plainText?: string; isPinned?: boolean }) =>
      apiRequest("PATCH", `/api/notes/${note.id}`, data).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
    },
  });

  const scheduleContentSave = useCallback((content: string, plainText: string) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveMutation.mutate({ content, plainText });
    }, 800);
  }, [note.id]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
      }),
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

  useEffect(() => {
    autoResizeTitle();
  }, [title]);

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

  // Toolbar button helper
  const ToolbarBtn = ({
    onClick, active, label, children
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
    const text = `${title}\n\n${editor?.getText() ?? ""}`;
    navigator.clipboard.writeText(text).then(() => {
      toast({ title: "Copied as plain text" });
    });
  };

  const handleExportText = () => {
    const content = `${title}\n\n${editor?.getText() ?? ""}`;
    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title || "note"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const togglePin = () => {
    saveMutation.mutate({ isPinned: !note.isPinned });
  };

  const notebookName = notebooks.find((nb) => nb.id === note.notebookId);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
      {/* Top bar */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 12px",
        borderBottom: "1px solid hsl(var(--border))",
        flexShrink: 0,
        minHeight: 48,
        background: "hsl(var(--paper))",
      }}>
        {!sidebarOpen && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className="toolbar-btn compact-btn"
                onClick={onSidebarToggle}
                aria-label="Toggle sidebar"
                data-testid="btn-toggle-sidebar-editor"
                style={{ minHeight: 34, minWidth: 34 }}
              >
                <PanelLeft size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContent>Show sidebar</TooltipContent>
          </Tooltip>
        )}

        {/* Notebook breadcrumb */}
        {notebookName && (
          <span style={{ fontFamily: "var(--font-body)", fontSize: "0.78rem", color: "hsl(var(--ink-faint))", marginLeft: 2 }}>
            {notebookName.emoji} {notebookName.name}
          </span>
        )}

        <div style={{ flex: 1 }} />

        {/* Save indicator */}
        {saveMutation.isPending && (
          <span style={{ fontFamily: "var(--font-body)", fontSize: "0.72rem", color: "hsl(var(--ink-faint))" }}>
            Saving…
          </span>
        )}

        {/* Pin */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              className={`toolbar-btn compact-btn ${note.isPinned ? "active" : ""}`}
              onClick={togglePin}
              aria-label={note.isPinned ? "Unpin" : "Pin note"}
              data-testid="btn-pin-note"
              style={{ minHeight: 34, minWidth: 34 }}
            >
              <Pin size={15} />
            </button>
          </TooltipTrigger>
          <TooltipContent>{note.isPinned ? "Unpin" : "Pin"}</TooltipContent>
        </Tooltip>

        {/* More actions */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="toolbar-btn compact-btn"
              aria-label="More actions"
              data-testid="btn-more-actions"
              style={{ minHeight: 34, minWidth: 34 }}
            >
              <MoreHorizontal size={15} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" style={{ minWidth: 180 }}>
            <DropdownMenuItem onClick={handleCopyMarkdown}>
              <Copy size={13} className="mr-2" /> Copy as Markdown
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleCopyPlain}>
              <Copy size={13} className="mr-2" /> Copy as plain text
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleExportText}>
              <FileDown size={13} className="mr-2" /> Export as .txt
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive" onClick={onDelete}>
              <Trash2 size={13} className="mr-2" /> Delete note
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Formatting toolbar */}
      <div className="editor-toolbar">
        <ToolbarBtn onClick={() => editor?.chain().focus().toggleBold().run()} active={editor?.isActive("bold")} label="Bold">
          <Bold size={14} />
        </ToolbarBtn>
        <ToolbarBtn onClick={() => editor?.chain().focus().toggleItalic().run()} active={editor?.isActive("italic")} label="Italic">
          <Italic size={14} />
        </ToolbarBtn>
        <ToolbarBtn onClick={() => editor?.chain().focus().toggleUnderline().run()} active={editor?.isActive("underline")} label="Underline">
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
      </div>

      {/* Editor content */}
      <div className="tiptap-editor">
        {/* Title */}
        <textarea
          ref={titleRef}
          value={title}
          onChange={handleTitleChange}
          onKeyDown={handleTitleKeyDown}
          placeholder="Title"
          className="note-title-input"
          data-testid="input-note-title"
          rows={1}
          style={{ marginBottom: 16 }}
        />

        {/* Body */}
        <EditorContent editor={editor} data-testid="editor-content" />
      </div>

      {/* Bottom meta bar */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "6px clamp(24px, 5vw, 80px)",
        borderTop: "1px solid hsl(var(--border))",
        flexShrink: 0,
        background: "hsl(var(--paper))",
      }}>
        <span style={{ fontFamily: "var(--font-body)", fontSize: "0.72rem", color: "hsl(var(--ink-faint))" }}>
          {wordCount} word{wordCount !== 1 ? "s" : ""}
        </span>
        <span style={{ fontFamily: "var(--font-body)", fontSize: "0.72rem", color: "hsl(var(--ink-faint))" }}>
          {charCount} char{charCount !== 1 ? "s" : ""}
        </span>
        {note.updatedAt && (
          <span style={{ fontFamily: "var(--font-body)", fontSize: "0.72rem", color: "hsl(var(--ink-faint))", marginLeft: "auto" }}>
            {new Date(note.updatedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </span>
        )}
      </div>
    </div>
  );
}

// Basic HTML → Markdown converter for export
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
