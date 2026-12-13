import { useState, useCallback, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Notebook, Note } from "@shared/schema";
import { useTheme } from "@/components/ThemeProvider";
import { useToast } from "@/hooks/use-toast";
import { useOffline } from "@/hooks/use-offline";
import Sidebar from "@/components/Sidebar";
import NoteList from "@/components/NoteList";
import Editor from "@/components/Editor";
import SyncPage from "@/pages/SyncPage";
import OfflineBanner from "@/components/OfflineBanner";
import DevicesPage from "@/pages/DevicesPage";
import MirrorView from "@/components/MirrorView";
import ShareDialog, { type ShareRequest } from "@/components/ShareDialog";
import RelayBanner from "@/components/RelayBanner";
import { useContinuity } from "@/hooks/use-continuity";
import {
  PanelLeft,
  Sun,
  Moon,
  Monitor,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export default function FolioApp() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const { toast } = useToast();
  const { isOffline, pendingOps, replaying, replayNow, refreshPending } = useOffline();

  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [selectedNotebookId, setSelectedNotebookId] = useState<number | "all" | null>("all");
  const [selectedNoteId, setSelectedNoteId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isMobile, setIsMobile] = useState(false);
  const [showSync, setShowSync] = useState(false);
  const [autoFocusTitle, setAutoFocusTitle] = useState(false);
  const [showDevices, setShowDevices] = useState(false);
  const [mirrorTarget, setMirrorTarget] = useState<string | null>(null);
  const [shareRequest, setShareRequest] = useState<ShareRequest | null>(null);
  const [initialScroll, setInitialScroll] = useState<number | undefined>(undefined);
  const continuity = useContinuity();

  // Detect mobile/iPad mini
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // Notebooks
  const { data: notebooks = [] } = useQuery<Notebook[]>({
    queryKey: ["/api/notebooks"],
  });

  // Notes list
  const notebookParam =
    searchQuery
      ? undefined
      : selectedNotebookId === "all"
      ? "all"
      : selectedNotebookId === null
      ? "null"
      : String(selectedNotebookId);

  const { data: notes = [], isLoading: notesLoading } = useQuery<Note[]>({
    queryKey: ["/api/notes", notebookParam, searchQuery],
    queryFn: async () => {
      let url = "/api/notes";
      const params = new URLSearchParams();
      if (searchQuery) params.set("search", searchQuery);
      else if (notebookParam) params.set("notebookId", notebookParam);
      const q = params.toString();
      return apiRequest("GET", `/api/notes${q ? "?" + q : ""}`).then((r) => r.json());
    },
  });

  // Selected note
  const { data: selectedNote } = useQuery<Note>({
    queryKey: ["/api/notes", selectedNoteId],
    enabled: selectedNoteId !== null,
  });

  // Create note
  const createNoteMutation = useMutation({
    mutationFn: async () => {
      const notebookId =
        selectedNotebookId === "all" || selectedNotebookId === null
          ? (notebooks[0]?.id ?? null)
          : selectedNotebookId;
      return apiRequest("POST", "/api/notes", {
        title: "Untitled",
        content: "",
        plainText: "",
        notebookId,
        isPinned: false,
      }).then((r) => r.json());
    },
    onSuccess: (note: Note) => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      setSelectedNoteId(note.id);
      setAutoFocusTitle(true);
    },
  });

  // Delete note
  const deleteNoteMutation = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/notes/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      setSelectedNoteId(null);
      toast({ title: "Note deleted" });
      refreshPending();
    },
  });

  const handleSelectNote = (id: number) => {
    setSelectedNoteId(id);
    setAutoFocusTitle(false);
    setInitialScroll(undefined);
    setShowSync(false);
    setShowDevices(false);
    setMirrorTarget(null);
    if (isMobile) setSidebarOpen(false);
  };

  // ── Continuity wiring ──────────────────────────────────────────────────────
  // Open a note from another device (App Relay, Quick Share, mirroring).
  useEffect(() => {
    continuity.setNavigator((noteId, scroll) => {
      setSelectedNoteId(noteId);
      setAutoFocusTitle(false);
      setInitialScroll(scroll);
      setShowSync(false);
      setShowDevices(false);
      setMirrorTarget(null);
      setSearchQuery("");
      if (window.innerWidth < 768) setSidebarOpen(false);
    });
    return () => continuity.setNavigator(null);
  }, [continuity.setNavigator]);

  // A note open here was deleted on another device
  useEffect(() => {
    return continuity.subscribeNoteChanges((e) => {
      if (e.action === "deleted" && e.noteId === selectedNoteId) {
        setSelectedNoteId(null);
        toast({ title: "This note was deleted on another device" });
      }
    });
  }, [continuity.subscribeNoteChanges, selectedNoteId, toast]);

  // Nothing open → tell other devices so they don't offer a stale handoff
  useEffect(() => {
    if (selectedNoteId === null) continuity.reportActivity(null);
  }, [selectedNoteId, continuity.reportActivity]);

  const openDevices = useCallback(() => {
    setShowDevices(true);
    setShowSync(false);
    setMirrorTarget(null);
    setSelectedNoteId(null);
    if (window.innerWidth < 768) setSidebarOpen(false);
  }, []);

  useEffect(() => {
    const h = () => openDevices();
    window.addEventListener("folio:open-devices", h);
    return () => window.removeEventListener("folio:open-devices", h);
  }, [openDevices]);

  const saveAsNote = useCallback(
    async (title: string, text: string) => {
      const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const content = text
        .split(/\n{2,}/)
        .map((para) => `<p>${esc(para).replace(/\n/g, "<br>")}</p>`)
        .join("");
      const notebookId =
        selectedNotebookId === "all" || selectedNotebookId === null ? (notebooks[0]?.id ?? null) : selectedNotebookId;
      const note: Note = await apiRequest("POST", "/api/notes", {
        title: title.slice(0, 120) || "Untitled",
        content,
        plainText: text,
        notebookId,
        isPinned: false,
      }).then((r) => r.json());
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      if (note?.id) {
        toast({ title: "Saved as a note" });
        handleSelectNote(note.id);
      }
    },
    [selectedNotebookId, notebooks, toast],
  );

  // Android/desktop share sheet → Folio (PWA share target)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("devices")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.hash);
      openDevices();
      return;
    }
    if (!params.has("text") && !params.has("url") && !params.has("title")) return;
    const parts = [params.get("title"), params.get("text"), params.get("url")].filter((p): p is string => !!p && !!p.trim());
    const text = Array.from(new Set(parts)).join("\n");
    window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    if (text) setShareRequest({ text });
  }, []);

  const hasDetail = !!(selectedNoteId || showSync || showDevices || mirrorTarget);

  const cycleTheme = () => {
    if (theme === "system") setTheme("light");
    else if (theme === "light") setTheme("dark");
    else setTheme("system");
  };

  const themeIcon =
    theme === "dark" ? <Moon size={16} /> : theme === "light" ? <Sun size={16} /> : <Monitor size={16} />;

  return (
    <TooltipProvider delayDuration={400}>
      <div id="folio-root" className={hasDetail ? "has-detail" : ""} style={{ display: "flex", flexDirection: "column", height: "100dvh", width: "100vw", overflow: "hidden" }}>
        <OfflineBanner isOffline={isOffline} pendingOps={pendingOps} replaying={replaying} onReplay={replayNow} />
        <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Mobile overlay backdrop */}
        {isMobile && sidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(0,0,0,0.3)",
              zIndex: 25,
            }}
          />
        )}

        {/* Sidebar */}
        <div
          className={`sidebar ${sidebarOpen ? (isMobile ? "open" : "") : "collapsed"}`}
          data-testid="sidebar"
        >
          <Sidebar
            notebooks={notebooks}
            selectedNotebookId={selectedNotebookId}
            onSelectNotebook={(id) => {
              setSelectedNotebookId(id);
              setSearchQuery("");
              setSelectedNoteId(null);
              setShowSync(false);
            }}
            onCollapse={() => setSidebarOpen(false)}
            onOpenSync={() => {
              setShowSync(true);
              setShowDevices(false);
              setMirrorTarget(null);
              setSelectedNoteId(null);
              if (isMobile) setSidebarOpen(false);
            }}
            onOpenDevices={openDevices}
          />
        </div>

        {/* Note list panel */}
        <div className="note-list-panel" data-testid="note-list-panel">
          {/* Note list header */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "10px 12px",
              borderBottom: "1px solid hsl(var(--border))",
              flexShrink: 0,
              minHeight: 52,
            }}
          >
            {!sidebarOpen && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    className="toolbar-btn compact-btn"
                    onClick={() => setSidebarOpen(true)}
                    data-testid="btn-open-sidebar"
                    aria-label="Open sidebar"
                    style={{ minHeight: 34, minWidth: 34 }}
                  >
                    <PanelLeft size={16} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Notebooks</TooltipContent>
              </Tooltip>
            )}
            <div style={{ flex: 1, fontFamily: "var(--font-display)", fontWeight: 600, fontSize: "0.9rem", color: "hsl(var(--ink))", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {searchQuery
                ? `Results for "${searchQuery}"`
                : selectedNotebookId === "all"
                ? "All Notes"
                : selectedNotebookId === null
                ? "Uncategorized"
                : (notebooks.find((n) => n.id === selectedNotebookId)?.emoji ?? "") +
                  " " +
                  (notebooks.find((n) => n.id === selectedNotebookId)?.name ?? "")}
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  className="toolbar-btn compact-btn"
                  onClick={cycleTheme}
                  data-testid="btn-theme-toggle"
                  aria-label="Toggle theme"
                  style={{ minHeight: 34, minWidth: 34 }}
                >
                  {themeIcon}
                </button>
              </TooltipTrigger>
              <TooltipContent>Toggle theme</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  className="toolbar-btn compact-btn"
                  onClick={() => createNoteMutation.mutate()}
                  data-testid="btn-new-note"
                  aria-label="New note"
                  style={{ minHeight: 34, minWidth: 34 }}
                >
                  <Plus size={16} />
                </button>
              </TooltipTrigger>
              <TooltipContent>New note</TooltipContent>
            </Tooltip>
          </div>

          {/* Search */}
          <div style={{ padding: "8px 12px", flexShrink: 0 }}>
            <input
              type="search"
              placeholder="Search notes…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              data-testid="input-search"
              style={{
                width: "100%",
                padding: "8px 12px",
                borderRadius: 8,
                border: "1px solid hsl(var(--border))",
                background: "hsl(var(--muted))",
                fontFamily: "var(--font-body)",
                fontSize: "0.875rem",
                color: "hsl(var(--ink))",
                outline: "none",
              }}
            />
          </div>

          {/* Note list */}
          <NoteList
            notes={notes}
            isLoading={notesLoading}
            selectedNoteId={selectedNoteId}
            onSelectNote={handleSelectNote}
            onDeleteNote={(id) => deleteNoteMutation.mutate(id)}
          />
        </div>

          {/* Editor / Sync panel */}
          <div className="editor-area" data-testid="editor-area">
            {mirrorTarget ? (
              <MirrorView deviceId={mirrorTarget} onClose={() => setMirrorTarget(null)} />
            ) : showDevices ? (
              <DevicesPage
                onBack={() => setShowDevices(false)}
                onMirror={(id) => {
                  setShowDevices(false);
                  setMirrorTarget(id);
                }}
                onShare={(req) => setShareRequest(req)}
                onSaveAsNote={saveAsNote}
              />
            ) : showSync ? (
              <SyncPage onBack={() => setShowSync(false)} />
            ) : selectedNoteId && selectedNote ? (
              <Editor
                key={selectedNoteId}
                note={selectedNote}
                notebooks={notebooks}
                onSidebarToggle={() => setSidebarOpen((v) => !v)}
                sidebarOpen={sidebarOpen}
                onDelete={() => deleteNoteMutation.mutate(selectedNoteId)}
                autoFocusTitle={autoFocusTitle}
                initialScroll={initialScroll}
                onBack={() => setSelectedNoteId(null)}
                onOpenShare={(noteId) => setShareRequest({ noteId, noteTitle: selectedNote.title })}
              />
            ) : (
              <div className="empty-state">
                {/* Folio logo */}
                <svg width="48" height="48" viewBox="0 0 48 48" fill="none" aria-label="Folio" style={{ opacity: 0.35 }}>
                  <rect x="8" y="4" width="28" height="36" rx="4" stroke="currentColor" strokeWidth="2" />
                  <rect x="12" y="18" width="16" height="2" rx="1" fill="currentColor" />
                  <rect x="12" y="23" width="12" height="2" rx="1" fill="currentColor" />
                  <rect x="12" y="28" width="14" height="2" rx="1" fill="currentColor" />
                  <rect x="12" y="12" width="20" height="3" rx="1.5" fill="currentColor" />
                  <path d="M36 34 L40 38" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                  <circle cx="38.5" cy="36.5" r="4" stroke="currentColor" strokeWidth="2" />
                </svg>
                <p style={{ fontFamily: "var(--font-display)", fontWeight: 500, fontSize: "1rem", color: "hsl(var(--ink-faint))" }}>
                  Select a note or create a new one
                </p>
                <button
                  onClick={() => createNoteMutation.mutate()}
                  data-testid="btn-empty-new-note"
                  style={{
                    marginTop: 8,
                    padding: "10px 20px",
                    borderRadius: 8,
                    background: "hsl(var(--primary))",
                    color: "hsl(var(--primary-foreground))",
                    fontFamily: "var(--font-body)",
                    fontWeight: 500,
                    fontSize: "0.875rem",
                    border: "none",
                    cursor: "pointer",
                    minHeight: 44,
                  }}
                >
                  New Note
                </button>
              </div>
            )}
          </div>
        </div>
        {!mirrorTarget && <RelayBanner currentNoteId={selectedNoteId} />}
        <ShareDialog request={shareRequest} onClose={() => setShareRequest(null)} />
      </div>
    </TooltipProvider>
  );
}
