/**
 * useOffline — tracks online/offline status + pending queue count.
 *
 * Returns:
 *   isOffline   – true when no network connectivity
 *   pendingOps  – number of queued mutations waiting to replay
 *   replayNow   – manually trigger queue replay
 */

import { useState, useEffect, useCallback } from "react";
import { replayQueue, getAllQueued } from "@/lib/offlineQueue";
import { queryClient } from "@/lib/queryClient";

export function useOffline() {
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [pendingOps, setPendingOps] = useState(0);
  const [replaying, setReplaying] = useState(false);

  // Refresh pending count
  const refreshPending = useCallback(async () => {
    const ops = await getAllQueued();
    setPendingOps(ops.length);
  }, []);

  // Listen for online/offline events
  useEffect(() => {
    const handleOnline = async () => {
      setIsOffline(false);
      // Auto-replay on reconnect
      const ops = await getAllQueued();
      if (ops.length > 0) {
        setReplaying(true);
        try {
          const { replayed } = await replayQueue();
          if (replayed > 0) {
            // Refresh all cached data after replaying
            queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
            queryClient.invalidateQueries({ queryKey: ["/api/notebooks"] });
          }
        } finally {
          setReplaying(false);
          refreshPending();
        }
      }
    };

    const handleOffline = () => {
      setIsOffline(true);
      refreshPending();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    // Initial count
    refreshPending();

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [refreshPending]);

  // Manual replay trigger
  const replayNow = useCallback(async () => {
    if (replaying) return;
    setReplaying(true);
    try {
      const { replayed } = await replayQueue();
      if (replayed > 0) {
        queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
        queryClient.invalidateQueries({ queryKey: ["/api/notebooks"] });
      }
    } finally {
      setReplaying(false);
      refreshPending();
    }
  }, [replaying, refreshPending]);

  return { isOffline, pendingOps, replaying, replayNow, refreshPending };
}
