import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useOffline } from "@/hooks/use-offline";
import type { Notebook } from "@shared/schema";
import {
  PanelLeft,
  Plus,
  Layers,
  MoreHorizontal,
  Pencil,
  Trash2,
  Check,
  X,
  Cloud,
  CloudOff,
  WifiOff,
  MonitorSmartphone,
} from "lucide-react";
import { useContinuity } from "@/hooks/use-continuity";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const EMOJIS = ["📓", "✏️", "💡", "📝", "🗒️", "📖", "🔖", "🌟", "🎯", "💭", "🧠", "🔥"];

interface SidebarProps {
  notebooks: Notebook[];
  selectedNotebookId: number | "all" | null;
  onSelectNotebook: (id: number | "all" | null) => void;
  onCollapse: () => void;
  onOpenSync: () => void;
  onOpenDevices: () => void;
}

export default function Sidebar({ notebooks, selectedNotebookId, onSelectNotebook, onCollapse, onOpenSync, onOpenDevices }: SidebarProps) {
  const { others, inbox } = useContinuity();
  const onlineDevices = others.filter((d) => d.online).length;
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmoji, setNewEmoji] = useState("📓");
  const { isOffline, pendingOps } = useOffline();

  const { data: syncStatus } = useQuery<{ providers: { provider: string; connected: boolean; email: string | null; lastSyncAt: string | null }[] }>({
    queryKey: ["/api/sync/status"],
    refetchInterval: 30000,
  });
  const connectedCount = syncStatus?.providers.filter((p) => p.connected).length ?? 0;

  const createNotebook = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/notebooks", { name: newName.trim() || "Notebook", emoji: newEmoji, sortOrder: notebooks.length }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notebooks"] });
      setShowNewForm(false);
      setNewName("");
      setNewEmoji("📓");
    },
  });

  const updateNotebook = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      apiRequest("PATCH", `/api/notebooks/${id}`, { name }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notebooks"] });
      setEditingId(null);
    },
  });

  const deleteNotebook = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/notebooks/${id}`),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ["/api/notebooks"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
    },
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px 10px", flexShrink: 0 }}>
        {/* Logo */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <svg width="22" height="22" viewBox="0 0 48 48" fill="none" aria-label="Folio logo" style={{ color: "hsl(var(--primary))" }}>
            <rect x="8" y="4" width="28" height="36" rx="4" stroke="currentColor" strokeWidth="2.5" />
            <rect x="12" y="18" width="16" height="2" rx="1" fill="currentColor" />
            <rect x="12" y="23" width="12" height="2" rx="1" fill="currentColor" />
            <rect x="12" y="28" width="14" height="2" rx="1" fill="currentColor" />
            <rect x="12" y="12" width="20" height="3" rx="1.5" fill="currentColor" />
            <path d="M36 34 L40 38" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="38.5" cy="36.5" r="4" stroke="currentColor" strokeWidth="2" />
          </svg>
          <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "1.05rem", color: "hsl(var(--ink))", letterSpacing: "-0.02em" }}>
            Folio
          </span>
        </div>
        <button
          className="toolbar-btn compact-btn"
          onClick={onCollapse}
          aria-label="Close sidebar"
          data-testid="btn-close-sidebar"
          style={{ minHeight: 34, minWidth: 34 }}
        >
          <PanelLeft size={15} />
        </button>
      </div>

      {/* All notes */}
      <div style={{ padding: "0 8px 4px" }}>
        <button
          onClick={() => onSelectNotebook("all")}
          data-testid="nav-all-notes"
          className={`note-card`}
          style={{
            width: "100%",
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "9px 10px",
            borderRadius: 8,
            border: "1px solid transparent",
            background: selectedNotebookId === "all" ? "hsl(var(--primary) / 0.08)" : "transparent",
            borderColor: selectedNotebookId === "all" ? "hsl(var(--primary) / 0.2)" : "transparent",
            color: selectedNotebookId === "all" ? "hsl(var(--primary))" : "hsl(var(--ink))",
            fontFamily: "var(--font-body)",
            fontWeight: selectedNotebookId === "all" ? 600 : 400,
            fontSize: "0.875rem",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <Layers size={15} />
          All Notes
        </button>
        <button
          onClick={onOpenDevices}
          data-testid="nav-devices"
          className="nav-devices"
        >
          <MonitorSmartphone size={15} />
          <span style={{ flex: 1 }}>Devices</span>
          {onlineDevices > 0 && <span className="presence-dot inline on" />}
          {inbox.length > 0 && <span className="chip-badge static">{inbox.length}</span>}
        </button>
      </div>

      {/* Notebooks section */}
      <div style={{ padding: "12px 12px 4px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
        <span style={{ fontFamily: "var(--font-display)", fontWeight: 600, fontSize: "0.7rem", color: "hsl(var(--ink-faint))", textTransform: "uppercase", letterSpacing: "0.08em" }}>
          Notebooks
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              className="toolbar-btn compact-btn"
              onClick={() => setShowNewForm(true)}
              data-testid="btn-new-notebook"
              aria-label="New notebook"
              style={{ minHeight: 28, minWidth: 28, width: 28, height: 28 }}
            >
              <Plus size={13} />
            </button>
          </TooltipTrigger>
          <TooltipContent>New notebook</TooltipContent>
        </Tooltip>
      </div>

      {/* New notebook form */}
      {showNewForm && (
        <div style={{ padding: "4px 10px 8px", flexShrink: 0 }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
            {EMOJIS.map((e) => (
              <button
                key={e}
                onClick={() => setNewEmoji(e)}
                style={{
                  width: 28, height: 28, borderRadius: 6, border: newEmoji === e ? "2px solid hsl(var(--primary))" : "1px solid hsl(var(--border))",
                  background: newEmoji === e ? "hsl(var(--primary) / 0.08)" : "transparent",
                  cursor: "pointer", fontSize: "0.9rem", display: "flex", alignItems: "center", justifyContent: "center",
                  minHeight: 28, minWidth: 28,
                }}
              >
                {e}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") createNotebook.mutate(); if (e.key === "Escape") setShowNewForm(false); }}
              placeholder="Notebook name"
              data-testid="input-new-notebook"
              style={{
                flex: 1, padding: "6px 10px", borderRadius: 6, border: "1px solid hsl(var(--border))",
                background: "hsl(var(--muted))", fontFamily: "var(--font-body)", fontSize: "0.8rem",
                color: "hsl(var(--ink))", outline: "none",
              }}
            />
            <button onClick={() => createNotebook.mutate()} style={{ padding: "6px 8px", borderRadius: 6, background: "hsl(var(--primary))", color: "hsl(var(--primary-foreground))", border: "none", cursor: "pointer", minHeight: 32, minWidth: 32 }}>
              <Check size={13} />
            </button>
            <button onClick={() => setShowNewForm(false)} style={{ padding: "6px 8px", borderRadius: 6, background: "hsl(var(--muted))", color: "hsl(var(--ink))", border: "none", cursor: "pointer", minHeight: 32, minWidth: 32 }}>
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Notebook list */}
      <div style={{ flex: 1, overflowY: "auto", padding: "0 8px 8px" }}>
        {notebooks.map((nb) => (
          <div key={nb.id} className="group" style={{ position: "relative", marginBottom: 2 }}>
            {editingId === nb.id ? (
              <div style={{ display: "flex", gap: 6, padding: "4px 4px" }}>
                <input
                  autoFocus
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") updateNotebook.mutate({ id: nb.id, name: editName });
                    if (e.key === "Escape") setEditingId(null);
                  }}
                  style={{ flex: 1, padding: "5px 8px", borderRadius: 6, border: "1px solid hsl(var(--primary))", background: "hsl(var(--muted))", fontFamily: "var(--font-body)", fontSize: "0.8rem", color: "hsl(var(--ink))", outline: "none" }}
                />
                <button onClick={() => updateNotebook.mutate({ id: nb.id, name: editName })} style={{ padding: "5px 7px", borderRadius: 6, background: "hsl(var(--primary))", color: "white", border: "none", cursor: "pointer", minHeight: 30, minWidth: 30 }}>
                  <Check size={12} />
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center" }}>
                <button
                  onClick={() => onSelectNotebook(nb.id)}
                  data-testid={`nav-notebook-${nb.id}`}
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    padding: "9px 10px",
                    borderRadius: 8,
                    border: "1px solid transparent",
                    background: selectedNotebookId === nb.id ? "hsl(var(--primary) / 0.08)" : "transparent",
                    borderColor: selectedNotebookId === nb.id ? "hsl(var(--primary) / 0.2)" : "transparent",
                    color: selectedNotebookId === nb.id ? "hsl(var(--primary))" : "hsl(var(--ink))",
                    fontFamily: "var(--font-body)",
                    fontWeight: selectedNotebookId === nb.id ? 600 : 400,
                    fontSize: "0.875rem",
                    cursor: "pointer",
                    textAlign: "left",
                    minHeight: 38,
                  }}
                >
                  <span>{nb.emoji}</span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nb.name}</span>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="toolbar-btn compact-btn"
                      data-testid={`btn-notebook-menu-${nb.id}`}
                      style={{ minHeight: 30, minWidth: 30, width: 30, height: 30, opacity: 0.5 }}
                    >
                      <MoreHorizontal size={13} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => { setEditingId(nb.id); setEditName(nb.name); }}>
                      <Pencil size={13} className="mr-2" /> Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-destructive"
                      onClick={() => deleteNotebook.mutate(nb.id)}
                    >
                      <Trash2 size={13} className="mr-2" /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Footer */}
      <div style={{ padding: "10px 14px", borderTop: "1px solid hsl(var(--border))", flexShrink: 0, display: "flex", alignItems: "center", gap: 8 }}>
        {/* Offline indicator */}
        {isOffline ? (
          <div
            data-testid="sidebar-offline-badge"
            style={{
              display: "flex", alignItems: "center", gap: 4,
              padding: "3px 7px", borderRadius: 5,
              background: "hsl(36 80% 55% / 0.12)",
              border: "1px solid hsl(36 80% 55% / 0.3)",
              color: "hsl(36 60% 38%)",
              fontFamily: "var(--font-body)", fontSize: "0.65rem", fontWeight: 600,
              flex: 1,
            }}
          >
            <WifiOff size={11} />
            <span>Offline{pendingOps > 0 ? ` · ${pendingOps}` : ""}</span>
          </div>
        ) : (
          <p style={{ fontFamily: "var(--font-body)", fontSize: "0.7rem", color: "hsl(var(--ink-faint))", flex: 1 }}>
            {notebooks.length} notebook{notebooks.length !== 1 ? "s" : ""}
          </p>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={onOpenDevices}
              data-testid="btn-open-devices"
              aria-label="Devices"
              className={`devices-chip ${onlineDevices > 0 ? "on" : ""}`}
            >
              <MonitorSmartphone size={12} />
              {onlineDevices > 0 ? onlineDevices : "Devices"}
              {inbox.length > 0 && <span className="chip-badge">{inbox.length}</span>}
            </button>
          </TooltipTrigger>
          <TooltipContent>
            {onlineDevices > 0 ? `${onlineDevices} other device${onlineDevices === 1 ? "" : "s"} online` : "Devices, mirroring & Quick Share"}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={onOpenSync}
              data-testid="btn-open-sync"
              aria-label="Cloud sync settings"
              style={{
                display: "flex", alignItems: "center", gap: 5,
                padding: "5px 9px", borderRadius: 7, border: "1px solid",
                borderColor: connectedCount > 0 ? "hsl(142 60% 45% / 0.3)" : "hsl(var(--border))",
                background: connectedCount > 0 ? "hsl(142 60% 45% / 0.08)" : "transparent",
                color: connectedCount > 0 ? "hsl(142 60% 32%)" : "hsl(var(--ink-faint))",
                fontFamily: "var(--font-body)", fontSize: "0.7rem", fontWeight: 500,
                cursor: "pointer", minHeight: 30,
              }}
            >
              {connectedCount > 0 ? <Cloud size={12} /> : <CloudOff size={12} />}
              {connectedCount > 0 ? `${connectedCount} synced` : "Sync"}
            </button>
          </TooltipTrigger>
          <TooltipContent>Cloud sync settings</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
