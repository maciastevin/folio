/**
 * OfflineBanner — a slim, non-intrusive strip that appears at the very top
 * of the app when the device loses connectivity.
 *
 * States:
 *   • Offline, no pending ops  → "You're offline. Notes are saved locally."
 *   • Offline, with pending ops → "You're offline. N change(s) will sync when you reconnect."
 *   • Online, replaying         → "Syncing N change(s)…"  (auto-hides after 2s)
 *   • Online, done              → hidden
 */

import { useEffect, useState, useRef } from "react";
import { WifiOff, RefreshCw, Check } from "lucide-react";

interface OfflineBannerProps {
  isOffline: boolean;
  pendingOps: number;
  replaying: boolean;
  onReplay: () => void;
}

export default function OfflineBanner({
  isOffline,
  pendingOps,
  replaying,
  onReplay,
}: OfflineBannerProps) {
  // Show "synced" flash for 2s after replaying completes
  const [showSynced, setShowSynced] = useState(false);
  const prevReplayingRef = useRef(replaying);

  useEffect(() => {
    if (!replaying && prevReplayingRef.current) {
      setShowSynced(true);
      const t = setTimeout(() => setShowSynced(false), 2000);
      prevReplayingRef.current = false;
      return () => clearTimeout(t);
    }
    prevReplayingRef.current = replaying;
  }, [replaying]);

  const visible = isOffline || replaying || showSynced;

  if (!visible) return null;

  // Determine label + color
  let bg = "hsl(36 80% 55%)"; // amber — offline
  let textColor = "#fff";
  let label = "";
  let icon = <WifiOff size={13} strokeWidth={2} />;

  if (replaying) {
    bg = "hsl(210 70% 50%)"; // blue — syncing
    label = `Syncing ${pendingOps} change${pendingOps !== 1 ? "s" : ""}…`;
    icon = (
      <RefreshCw
        size={13}
        strokeWidth={2}
        style={{ animation: "spin 1s linear infinite" }}
      />
    );
  } else if (showSynced) {
    bg = "hsl(142 60% 42%)"; // green — done
    label = "All changes synced";
    icon = <Check size={13} strokeWidth={2.5} />;
  } else if (isOffline) {
    if (pendingOps > 0) {
      label = `Offline — ${pendingOps} unsaved change${pendingOps !== 1 ? "s" : ""} will sync on reconnect`;
    } else {
      label = "Offline — notes are saved locally";
    }
  }

  return (
    <>
      <style>{`
        @keyframes bannerIn {
          from { opacity: 0; transform: translateY(-100%); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
      `}</style>
      <div
        data-testid="offline-banner"
        role="status"
        aria-live="polite"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 7,
          padding: "6px 16px",
          background: bg,
          color: textColor,
          fontFamily: "var(--font-body)",
          fontSize: "0.75rem",
          fontWeight: 500,
          flexShrink: 0,
          animation: "bannerIn 0.25s ease",
          zIndex: 100,
          letterSpacing: "0.01em",
        }}
      >
        {icon}
        <span>{label}</span>
        {isOffline && pendingOps > 0 && !replaying && (
          <button
            onClick={onReplay}
            data-testid="btn-retry-sync"
            style={{
              marginLeft: 6,
              padding: "2px 8px",
              borderRadius: 4,
              border: "1px solid rgba(255,255,255,0.5)",
              background: "rgba(255,255,255,0.18)",
              color: "#fff",
              fontFamily: "var(--font-body)",
              fontSize: "0.7rem",
              fontWeight: 600,
              cursor: "pointer",
              letterSpacing: "0.01em",
            }}
          >
            Retry now
          </button>
        )}
      </div>
    </>
  );
}
