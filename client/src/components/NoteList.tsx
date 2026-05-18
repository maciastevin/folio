import type { Note } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { Pin, Trash2, MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";

interface NoteListProps {
  notes: Note[];
  isLoading: boolean;
  selectedNoteId: number | null;
  onSelectNote: (id: number) => void;
  onDeleteNote: (id: number) => void;
}

function timeAgo(d: Date | string | number | null): string {
  if (!d) return "";
  try {
    return formatDistanceToNow(new Date(d), { addSuffix: true });
  } catch {
    return "";
  }
}

function excerpt(text: string): string {
  const stripped = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return stripped.length > 80 ? stripped.slice(0, 80) + "…" : stripped;
}

export default function NoteList({ notes, isLoading, selectedNoteId, onSelectNote, onDeleteNote }: NoteListProps) {
  if (isLoading) {
    return (
      <div style={{ flex: 1, overflowY: "auto", padding: "8px" }}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} style={{ padding: "10px 12px", marginBottom: 4 }}>
            <Skeleton style={{ height: 14, width: "70%", marginBottom: 6 }} />
            <Skeleton style={{ height: 12, width: "90%" }} />
          </div>
        ))}
      </div>
    );
  }

  if (notes.length === 0) {
    return (
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <p style={{ fontFamily: "var(--font-body)", fontSize: "0.85rem", color: "hsl(var(--ink-faint))", textAlign: "center" }}>
          No notes yet
        </p>
      </div>
    );
  }

  // Sort: pinned first, then by updatedAt
  const sorted = [...notes].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    return new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime();
  });

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: "4px 8px 12px" }}>
      {sorted.map((note) => (
        <div
          key={note.id}
          className={`note-card ${selectedNoteId === note.id ? "active" : ""} fade-in`}
          data-testid={`note-card-${note.id}`}
          style={{ marginBottom: 2, position: "relative" }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <div
              onClick={() => onSelectNote(note.id)}
              style={{ flex: 1, cursor: "pointer", overflow: "hidden" }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 3 }}>
                {note.isPinned && <Pin size={10} style={{ color: "hsl(var(--primary))", flexShrink: 0 }} />}
                <span style={{
                  fontFamily: "var(--font-display)",
                  fontWeight: 600,
                  fontSize: "0.875rem",
                  color: "hsl(var(--ink))",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  display: "block",
                }}>
                  {note.title || "Untitled"}
                </span>
              </div>
              <p style={{
                fontFamily: "var(--font-body)",
                fontSize: "0.78rem",
                color: "hsl(var(--ink-muted))",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                margin: 0,
                lineHeight: 1.4,
              }}>
                {excerpt(note.content) || "Empty note"}
              </p>
              <p style={{
                fontFamily: "var(--font-body)",
                fontSize: "0.7rem",
                color: "hsl(var(--ink-faint))",
                marginTop: 4,
              }}>
                {timeAgo(note.updatedAt)}
              </p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="toolbar-btn compact-btn"
                  data-testid={`btn-note-menu-${note.id}`}
                  style={{ minHeight: 28, minWidth: 28, width: 28, height: 28, opacity: 0.4, flexShrink: 0 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <MoreHorizontal size={12} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  className="text-destructive"
                  onClick={() => onDeleteNote(note.id)}
                >
                  <Trash2 size={13} className="mr-2" /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      ))}
    </div>
  );
}
