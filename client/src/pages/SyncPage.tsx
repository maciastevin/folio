import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  Cloud,
  CloudOff,
  RefreshCw,
  LogOut,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Download,
  Upload,
  ExternalLink,
  Info,
} from "lucide-react";

// Google Drive SVG logo
const GoogleDriveIcon = () => (
  <svg viewBox="0 0 87.3 78" width="22" height="22" xmlns="http://www.w3.org/2000/svg">
    <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/>
    <path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="#00ac47"/>
    <path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#ea4335"/>
    <path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d"/>
    <path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc"/>
    <path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/>
  </svg>
);

// OneDrive SVG logo
const OneDriveIcon = () => (
  <svg viewBox="0 0 44 28" width="28" height="18" xmlns="http://www.w3.org/2000/svg">
    <path d="M26.563 5.985A10.54 10.54 0 0 0 17.5 1C12.515 1 8.346 4.682 7.647 9.5A8.504 8.504 0 0 0 0 18a8.5 8.5 0 0 0 8.5 8.5h17.63A8.37 8.37 0 0 0 34.5 18c0-4.354-3.318-7.938-7.584-8.373a10.46 10.46 0 0 0-.353-3.642z" fill="#0364b8"/>
    <path d="M27.5 9.5a8.5 8.5 0 1 1 0 17H8.5a8.5 8.5 0 0 1 0-17z" fill="#0078d4" opacity="0.6"/>
    <path d="M44 18a8 8 0 0 1-8 8H26.13a8.37 8.37 0 0 0 1.87-5.5c0-1.476-.376-2.865-1.035-4.075A8 8 0 0 1 44 18z" fill="#1490df"/>
  </svg>
);

interface ProviderStatus {
  provider: string;
  connected: boolean;
  email: string | null;
  lastSyncAt: string | null;
}

interface SyncResult {
  pushed?: number;
  imported?: number;
  updated?: number;
  errors?: string[];
  push?: { pushed: number; errors: string[] };
  pull?: { imported: number; updated: number; errors: string[] };
}

export default function SyncPage({ onBack }: { onBack: () => void }) {
  const { toast } = useToast();
  const [syncingProvider, setSyncingProvider] = useState<string | null>(null);
  const [lastResults, setLastResults] = useState<Record<string, SyncResult>>({});

  // Read URL params for OAuth callback results
  useEffect(() => {
    const hash = window.location.hash;
    const params = new URLSearchParams(hash.includes("?") ? hash.split("?")[1] : "");
    const connected = params.get("connected");
    const error = params.get("error");
    if (connected) {
      toast({ title: `Connected to ${connected === "google" ? "Google Drive" : "OneDrive"}` });
      queryClient.invalidateQueries({ queryKey: ["/api/sync/status"] });
      // Clean up URL
      window.history.replaceState(null, "", window.location.pathname + "#/sync");
    }
    if (error) {
      toast({ title: "Connection failed", description: error, variant: "destructive" });
      window.history.replaceState(null, "", window.location.pathname + "#/sync");
    }
  }, []);

  const { data: statusData, isLoading } = useQuery<{ providers: ProviderStatus[] }>({
    queryKey: ["/api/sync/status"],
    refetchInterval: syncingProvider ? 3000 : false,
  });

  const syncMutation = useMutation({
    mutationFn: async (provider: string) => {
      setSyncingProvider(provider);
      return apiRequest("POST", `/api/sync/sync/${provider}`).then((r) => r.json());
    },
    onSuccess: (data, provider) => {
      setSyncingProvider(null);
      setLastResults((prev) => ({ ...prev, [provider]: data }));
      queryClient.invalidateQueries({ queryKey: ["/api/sync/status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      const r = data as any;
      const pushed = r.push?.pushed ?? 0;
      const imported = r.pull?.imported ?? 0;
      const updated = r.pull?.updated ?? 0;
      toast({ title: `Sync complete — ${pushed} pushed, ${imported} imported, ${updated} updated` });
    },
    onError: (err: any, provider) => {
      setSyncingProvider(null);
      toast({ title: "Sync failed", description: err.message, variant: "destructive" });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: (provider: string) => apiRequest("DELETE", `/api/sync/disconnect/${provider}`),
    onSuccess: (_, provider) => {
      queryClient.invalidateQueries({ queryKey: ["/api/sync/status"] });
      toast({ title: `Disconnected from ${provider === "google" ? "Google Drive" : "OneDrive"}` });
    },
  });

  const handleConnect = (provider: string) => {
    // Navigate to OAuth URL
    window.location.href = `/api/sync/connect/${provider}`;
  };

  const providers = statusData?.providers ?? [
    { provider: "google", connected: false, email: null, lastSyncAt: null },
    { provider: "onedrive", connected: false, email: null, lastSyncAt: null },
  ];

  const providerMeta: Record<string, { name: string; icon: React.ReactNode; description: string; color: string }> = {
    google: {
      name: "Google Drive",
      icon: <GoogleDriveIcon />,
      description: "Sync notes to a \"Folio Notes\" folder in your Google Drive",
      color: "#1a73e8",
    },
    onedrive: {
      name: "Microsoft OneDrive",
      icon: <OneDriveIcon />,
      description: "Sync notes to a \"Folio Notes\" folder in your OneDrive",
      color: "#0078d4",
    },
  };

  return (
    <div style={{
      display: "flex", flexDirection: "column", height: "100%",
      background: "hsl(var(--paper))", overflow: "hidden",
    }}>
      {/* Header */}
      <div style={{
        display: "flex", alignItems: "center", gap: 12, padding: "12px 20px",
        borderBottom: "1px solid hsl(var(--border))", flexShrink: 0,
      }}>
        <button
          onClick={onBack}
          data-testid="btn-sync-back"
          style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            width: 34, height: 34, borderRadius: 8, border: "none",
            background: "transparent", color: "hsl(var(--ink-muted))",
            cursor: "pointer",
          }}
        >
          <ArrowLeft size={16} />
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Cloud size={18} style={{ color: "hsl(var(--primary))" }} />
          <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: "1.05rem", color: "hsl(var(--ink))" }}>
            Cloud Sync
          </span>
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflowY: "auto", padding: "24px 20px" }}>

        {/* Info banner */}
        <div style={{
          display: "flex", gap: 10, padding: "12px 16px", borderRadius: 10,
          background: "hsl(var(--primary) / 0.06)", border: "1px solid hsl(var(--primary) / 0.18)",
          marginBottom: 24,
        }}>
          <Info size={15} style={{ color: "hsl(var(--primary))", flexShrink: 0, marginTop: 1 }} />
          <p style={{ fontFamily: "var(--font-body)", fontSize: "0.82rem", color: "hsl(var(--ink-muted))", lineHeight: 1.5, margin: 0 }}>
            Notes sync as <strong>.md</strong> (Markdown) and <strong>.json</strong> files to a <strong>Folio Notes</strong> folder.
            Two-way sync: cloud changes import back to Folio. Conflict resolution uses the most recently edited version.
          </p>
        </div>

        {/* iCloud notice */}
        <div style={{
          display: "flex", gap: 10, padding: "12px 16px", borderRadius: 10,
          background: "hsl(var(--muted))", border: "1px solid hsl(var(--border))",
          marginBottom: 24,
        }}>
          <CloudOff size={15} style={{ color: "hsl(var(--ink-faint))", flexShrink: 0, marginTop: 1 }} />
          <div>
            <p style={{ fontFamily: "var(--font-body)", fontSize: "0.82rem", color: "hsl(var(--ink-muted))", lineHeight: 1.5, margin: 0 }}>
              <strong>iCloud</strong> — Apple doesn't provide a public web API for iCloud Drive. Sync is only available through native iOS/macOS apps distributed via the App Store. It's not technically possible in a web app.
            </p>
          </div>
        </div>

        {/* Provider cards */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {providers.map((p) => {
            const meta = providerMeta[p.provider];
            if (!meta) return null;
            const isSyncing = syncingProvider === p.provider;
            const result = lastResults[p.provider];

            return (
              <div key={p.provider} data-testid={`sync-card-${p.provider}`} style={{
                borderRadius: 14, border: "1px solid hsl(var(--border))",
                background: "hsl(var(--card))", overflow: "hidden",
              }}>
                {/* Card header */}
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 18px", borderBottom: p.connected ? "1px solid hsl(var(--border))" : "none" }}>
                  <div style={{ flexShrink: 0 }}>{meta.icon}</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontFamily: "var(--font-display)", fontWeight: 600, fontSize: "0.95rem", color: "hsl(var(--ink))" }}>
                      {meta.name}
                    </div>
                    {p.connected && p.email ? (
                      <div style={{ fontFamily: "var(--font-body)", fontSize: "0.78rem", color: "hsl(var(--ink-muted))", marginTop: 2 }}>
                        {p.email}
                      </div>
                    ) : (
                      <div style={{ fontFamily: "var(--font-body)", fontSize: "0.78rem", color: "hsl(var(--ink-faint))", marginTop: 2 }}>
                        {meta.description}
                      </div>
                    )}
                  </div>

                  {/* Status chip */}
                  <div style={{
                    display: "flex", alignItems: "center", gap: 5, padding: "4px 10px",
                    borderRadius: 99, fontSize: "0.72rem", fontFamily: "var(--font-body)", fontWeight: 500,
                    background: p.connected ? "hsl(142 60% 45% / 0.12)" : "hsl(var(--muted))",
                    color: p.connected ? "hsl(142 60% 32%)" : "hsl(var(--ink-faint))",
                    border: `1px solid ${p.connected ? "hsl(142 60% 45% / 0.25)" : "hsl(var(--border))"}`,
                  }}>
                    {p.connected ? <CheckCircle2 size={11} /> : <CloudOff size={11} />}
                    {p.connected ? "Connected" : "Not connected"}
                  </div>
                </div>

                {/* Connected: controls */}
                {p.connected && (
                  <div style={{ padding: "14px 18px" }}>
                    {/* Last sync info */}
                    {p.lastSyncAt && (
                      <p style={{ fontFamily: "var(--font-body)", fontSize: "0.75rem", color: "hsl(var(--ink-faint))", marginBottom: 12 }}>
                        Last synced {new Date(p.lastSyncAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </p>
                    )}

                    {/* Sync result */}
                    {result && (
                      <div style={{
                        padding: "8px 12px", borderRadius: 8, background: "hsl(var(--muted))",
                        marginBottom: 12, fontFamily: "var(--font-body)", fontSize: "0.78rem", color: "hsl(var(--ink-muted))",
                      }}>
                        {result.push && <>↑ {result.push.pushed} notes pushed · </>}
                        {result.pull && <>{result.pull.imported} imported · {result.pull.updated} updated</>}
                        {result.push?.errors?.length && result.push.errors.length > 0 ? (
                          <span style={{ color: "hsl(var(--destructive))" }}> · {result.push.errors.length} errors</span>
                        ) : null}
                      </div>
                    )}

                    {/* Action buttons */}
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        onClick={() => syncMutation.mutate(p.provider)}
                        disabled={isSyncing}
                        data-testid={`btn-sync-${p.provider}`}
                        style={{
                          display: "flex", alignItems: "center", gap: 6,
                          padding: "9px 16px", borderRadius: 8, border: "none",
                          background: "hsl(var(--primary))", color: "hsl(var(--primary-foreground))",
                          fontFamily: "var(--font-body)", fontSize: "0.82rem", fontWeight: 500,
                          cursor: isSyncing ? "not-allowed" : "pointer", opacity: isSyncing ? 0.7 : 1,
                          minHeight: 38,
                        }}
                      >
                        <RefreshCw size={14} style={{ animation: isSyncing ? "spin 1s linear infinite" : "none" }} />
                        {isSyncing ? "Syncing…" : "Sync now"}
                      </button>

                      <button
                        onClick={() => disconnectMutation.mutate(p.provider)}
                        data-testid={`btn-disconnect-${p.provider}`}
                        style={{
                          display: "flex", alignItems: "center", gap: 6,
                          padding: "9px 14px", borderRadius: 8,
                          border: "1px solid hsl(var(--border))", background: "transparent",
                          color: "hsl(var(--ink-muted))",
                          fontFamily: "var(--font-body)", fontSize: "0.82rem",
                          cursor: "pointer", minHeight: 38,
                        }}
                      >
                        <LogOut size={13} />
                        Disconnect
                      </button>
                    </div>
                  </div>
                )}

                {/* Not connected: connect button */}
                {!p.connected && (
                  <div style={{ padding: "0 18px 16px" }}>
                    <button
                      onClick={() => handleConnect(p.provider)}
                      data-testid={`btn-connect-${p.provider}`}
                      style={{
                        display: "flex", alignItems: "center", gap: 8,
                        padding: "10px 18px", borderRadius: 8, border: "1.5px solid",
                        borderColor: p.provider === "google" ? "#1a73e8" : "#0078d4",
                        background: "transparent",
                        color: p.provider === "google" ? "#1a73e8" : "#0078d4",
                        fontFamily: "var(--font-body)", fontSize: "0.85rem", fontWeight: 500,
                        cursor: "pointer", minHeight: 44,
                        transition: "background 0.15s",
                      }}
                    >
                      <ExternalLink size={14} />
                      Connect {meta.name}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Setup instructions */}
        <div style={{
          marginTop: 28, padding: "16px 18px", borderRadius: 12,
          border: "1px solid hsl(var(--border))", background: "hsl(var(--muted))",
        }}>
          <p style={{ fontFamily: "var(--font-display)", fontWeight: 600, fontSize: "0.85rem", color: "hsl(var(--ink))", marginBottom: 10 }}>
            First-time setup required
          </p>
          <p style={{ fontFamily: "var(--font-body)", fontSize: "0.78rem", color: "hsl(var(--ink-muted))", lineHeight: 1.6, marginBottom: 10 }}>
            OAuth credentials need to be added to your server's environment before connecting:
          </p>
          <div style={{
            fontFamily: "var(--font-mono)", fontSize: "0.75rem", color: "hsl(var(--ink))",
            background: "hsl(var(--paper))", padding: "10px 12px", borderRadius: 8,
            border: "1px solid hsl(var(--border))", lineHeight: 2,
          }}>
            <div style={{ color: "hsl(var(--ink-faint))" }}># Google Drive</div>
            <div>GOOGLE_CLIENT_ID=your_client_id</div>
            <div>GOOGLE_CLIENT_SECRET=your_client_secret</div>
            <br />
            <div style={{ color: "hsl(var(--ink-faint))" }}># Microsoft OneDrive</div>
            <div>MICROSOFT_CLIENT_ID=your_client_id</div>
            <div>MICROSOFT_CLIENT_SECRET=your_client_secret</div>
          </div>
          <p style={{ fontFamily: "var(--font-body)", fontSize: "0.75rem", color: "hsl(var(--ink-faint))", marginTop: 10, lineHeight: 1.5 }}>
            → <strong>Google</strong>: console.cloud.google.com → Enable Drive API → Create OAuth credentials → add redirect URI: <code style={{ background: "hsl(var(--paper))", padding: "1px 5px", borderRadius: 4 }}>https://your-domain/api/sync/callback/google</code>
            <br />
            → <strong>Microsoft</strong>: portal.azure.com → App registrations → New registration → add redirect URI: <code style={{ background: "hsl(var(--paper))", padding: "1px 5px", borderRadius: 4 }}>https://your-domain/api/sync/callback/onedrive</code>
          </p>
        </div>
      </div>

      {/* Spinning animation */}
      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
