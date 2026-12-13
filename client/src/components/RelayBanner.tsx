import { useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { useContinuity } from "@/hooks/use-continuity";
import DeviceIcon from "./DeviceIcon";

const RECENT_MS = 10 * 60 * 1000;

/**
 * App Relay: when another device is working on a note, offer to continue it
 * here, at the same spot.
 */
export default function RelayBanner({ currentNoteId }: { currentNoteId: number | null }) {
  const { others, settings, openNote } = useContinuity();
  const [dismissed, setDismissed] = useState<string | null>(null);

  if (!settings.relay) return null;

  const candidate = others
    .filter(
      (d) =>
        d.online &&
        d.activity?.noteId != null &&
        d.activity.noteId !== currentNoteId &&
        Date.now() - d.activity.updatedAt < RECENT_MS,
    )
    .sort((a, b) => (b.activity!.updatedAt ?? 0) - (a.activity!.updatedAt ?? 0))[0];

  if (!candidate?.activity) return null;
  const key = `${candidate.id}:${candidate.activity.noteId}`;
  if (dismissed === key) return null;

  const a = candidate.activity;
  return (
    <div className="relay-banner" role="status" data-testid="relay-banner">
      <button className="relay-main" onClick={() => openNote(a.noteId!, a.scroll)} data-testid="btn-relay-continue">
        <span className="relay-icon">
          <DeviceIcon kind={candidate.kind} size={16} />
        </span>
        <span className="relay-text">
          <span className="relay-from">From {candidate.name}</span>
          <span className="relay-title">{a.noteTitle || "Untitled"}</span>
        </span>
        <span className="relay-cta">
          Continue <ArrowRight size={13} />
        </span>
      </button>
      <button className="relay-close" onClick={() => setDismissed(key)} aria-label="Dismiss">
        <X size={13} />
      </button>
    </div>
  );
}
