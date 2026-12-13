import { Smartphone, Tablet, Monitor } from "lucide-react";
import type { DeviceKind } from "@shared/continuity";

export default function DeviceIcon({ kind, size = 13 }: { kind: DeviceKind; size?: number }) {
  if (kind === "phone") return <Smartphone size={size} />;
  if (kind === "tablet") return <Tablet size={size} />;
  return <Monitor size={size} />;
}
