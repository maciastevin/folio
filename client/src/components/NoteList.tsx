import type { Note } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { Pin, Trash2, MoreHorizontal, Cloud } from "lucide-react";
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
  return stripped.length > 90 ? stripped.slice(0, 90) + "…" : stripped;
}

export default function NoteList({ notes, isLoading, selectedNoteId, onSelectNote, onDeleteNote }: NoteListProps) {
  if (isLoading) {
    return (
      <div style={{ flex: 1, overflowY: "auto", padding: "8px" }}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} style={{ padding: "10px 12px", marginBottom: 4 }}>
            <Skeleton style={{ height: 14, width: "70%", marginBottom: 6 }} />
            <Skeleton style={{ height: 12, width: "90%", marginBottom: 4 }} />
            <Skeleton style={{ height: 10, width: "35%" }} />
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
      {sorted.map((note, i) => {
        const isActive = selectedNoteId === note.id;
        const isSynced = note.syncStatus === "synced" && !!note.syncedAt;

        return (
          <div
            key={note.id}
            className={`note-card note-card-group ${isActive ? "active" : ""}`}
            data-testid={`note-card-${note.id}`}
            style={{
              marginBottom: 2,
              position: "relative",
              animationDelay: `${i * 30}ms`,
            }}
            onClick={() => onSelectNote(note.id)}
          >
            {/* Pin indicator stripe */}
            {note.isPinned && (
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  left: 0,
                  top: "20%",
                  bottom: "20%",
                  width: 2.5,
                  borderRadius: 2,
                  background: "hsl(var(--primary) / 0.6)",
                }}
              />
            )}

            <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
              <div style={{ flex: 1, overflow: "hidden", paddingLeft: note.isPinned ? 6 : 0 }}>
                {/* Title row */}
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
                    flex: 1,
                  }}>
                    {note.title || "Untitled"}
                  </span>
                  {/* Cloud sync dot */}
                  {isSynced && (
                    <span
                      title="Synced to cloud"
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        background: "hsl(142 55% 46%)",
                        flexShrink: 0,
                        display: "inline-block",
                      }}
                    />
                  )}
                </div>
                {/* Excerpt */}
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
                {/* Timestamp */}
                <p style={{
                  fontFamily: "var(--font-body)",
                  fontSize: "0.7rem",
                  color: "hsl(var(--ink-faint))",
                  marginTop: 4,
                  marginBottom: 0,
                }}>
                  {timeAgo(note.updatedAt)}
                </p>
              </div>

              {/* Context menu — revealed on hover via CSS class */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="toolbar-btn compact-btn note-menu-btn"
                    data-testid={`btn-note-menu-${note.id}`}
                    style={{
                      minHeight: 28,
                      minWidth: 28,
                      width: 28,
                      height: 28,
                      flexShrink: 0,
                      marginTop: 2,
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <MoreHorizontal size={13} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    className="text-destructive"
                    onClick={(e) => { e.stopPropagation(); onDeleteNote(note.id); }}
                  >
                    <Trash2 size={13} className="mr-2" /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        );
      })}
    </div>
  );
}
