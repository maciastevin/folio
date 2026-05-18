import { useState, useEffect, useRef } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Undo2, Trash2, Download, ChevronDown } from "lucide-react";
import type { ToolType } from "./InkCanvas";

// ── Pen tool icon ──────────────────────────────────────────────────────────
const PenIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
    <path d="m15 5 4 4"/>
  </svg>
);

const HighlighterIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="m9 11-6 6v3h9l3-3"/>
    <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>
    <path d="M14 4 18 8"/>
    <path d="M9 11 13 15"/>
  </svg>
);

const EraserIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/>
    <path d="M22 21H7"/>
    <path d="m5 11 9 9"/>
  </svg>
);

// ── Color options ──────────────────────────────────────────────────────────
const INK_COLORS = [
  { label: "Ink black",    value: "#1a1916" },
  { label: "Graphite",     value: "#64625e" },
  { label: "Navy",         value: "#1e3a5f" },
  { label: "Forest",       value: "#1e4620" },
  { label: "Crimson",      value: "#8b1a2e" },
  { label: "Rust",         value: "#8b3a1a" },
  { label: "Sky",          value: "#2a7abf" },
  { label: "Sage",         value: "#5a7a5a" },
];

const HIGHLIGHT_COLORS = [
  { label: "Yellow",  value: "#fde047" },
  { label: "Mint",    value: "#86efac" },
  { label: "Peach",   value: "#fca5a5" },
  { label: "Lavender",value: "#c4b5fd" },
  { label: "Sky",     value: "#7dd3fc" },
];

const WIDTHS = [
  { label: "Fine",   value: 1.5 },
  { label: "Medium", value: 3 },
  { label: "Bold",   value: 6 },
  { label: "Thick",  value: 12 },
];

// ── Props ──────────────────────────────────────────────────────────────────
interface PencilToolbarProps {
  tool: ToolType;
  color: string;
  width: number;
  onToolChange: (t: ToolType) => void;
  onColorChange: (c: string) => void;
  onWidthChange: (w: number) => void;
  onUndo: () => void;
  onClear: () => void;
  onExport: () => void;
  strokeCount: number;
}

export default function PencilToolbar({
  tool,
  color,
  width,
  onToolChange,
  onColorChange,
  onWidthChange,
  onUndo,
  onClear,
  onExport,
  strokeCount,
}: PencilToolbarProps) {
  const [showColorPicker, setShowColorPicker] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);

  // Close color picker on outside click
  useEffect(() => {
    if (!showColorPicker) return;
    const handler = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setShowColorPicker(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showColorPicker]);

  const colors = tool === "highlighter" ? HIGHLIGHT_COLORS : INK_COLORS;
  const currentWidth = WIDTHS.find((w) => w.value === width) ?? WIDTHS[1];

  return (
    <div
      data-testid="pencil-toolbar"
      ref={toolbarRef}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 4,
        padding: "6px 14px",
        borderBottom: "1px solid hsl(var(--border))",
        background: "hsl(var(--paper))",
        flexShrink: 0,
        flexWrap: "wrap",
        position: "relative",
      }}
    >
      {/* Tool selector */}
      <div style={{ display: "flex", alignItems: "center", gap: 2, marginRight: 6 }}>
        <ToolBtn
          active={tool === "pen"}
          label="Pen"
          onClick={() => onToolChange("pen")}
          testId="btn-tool-pen"
        >
          <PenIcon size={15} />
        </ToolBtn>
        <ToolBtn
          active={tool === "highlighter"}
          label="Highlighter"
          onClick={() => onToolChange("highlighter")}
          testId="btn-tool-highlighter"
        >
          <HighlighterIcon size={15} />
        </ToolBtn>
        <ToolBtn
          active={tool === "eraser"}
          label="Eraser"
          onClick={() => onToolChange("eraser")}
          testId="btn-tool-eraser"
        >
          <EraserIcon size={15} />
        </ToolBtn>
      </div>

      <div style={{ width: 1, height: 20, background: "hsl(var(--border))", marginRight: 6 }} />

      {/* Color swatch + picker */}
      {tool !== "eraser" && (
        <div style={{ position: "relative" }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => setShowColorPicker((v) => !v)}
                data-testid="btn-color-swatch"
                aria-label="Choose color"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "5px 8px",
                  borderRadius: 7,
                  border: "1.5px solid hsl(var(--border))",
                  background: "transparent",
                  cursor: "pointer",
                  minHeight: 34,
                }}
              >
                <span style={{
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  background: color,
                  border: "1.5px solid rgba(0,0,0,0.12)",
                  flexShrink: 0,
                }} />
                <ChevronDown size={11} style={{ color: "hsl(var(--ink-muted))", opacity: 0.7 }} />
              </button>
            </TooltipTrigger>
            <TooltipContent>Ink color</TooltipContent>
          </Tooltip>

          {showColorPicker && (
            <div
              className="color-picker-popover"
              style={{
                position: "absolute",
                top: "calc(100% + 6px)",
                left: 0,
                background: "hsl(var(--paper))",
                border: "1px solid hsl(var(--border))",
                borderRadius: 10,
                padding: "10px 12px",
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                zIndex: 50,
                boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
                width: tool === "highlighter" ? 180 : 200,
              }}
            >
              {colors.map((c) => (
                <Tooltip key={c.value}>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => { onColorChange(c.value); setShowColorPicker(false); }}
                      aria-label={c.label}
                      data-testid={`btn-color-${c.label.toLowerCase().replace(/\s/g, "-")}`}
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: "50%",
                        background: c.value,
                        border: color === c.value ? "2.5px solid hsl(var(--primary))" : "1.5px solid rgba(0,0,0,0.1)",
                        cursor: "pointer",
                        minHeight: 26,
                        minWidth: 26,
                        outline: color === c.value ? "2px solid hsl(var(--primary) / 0.3)" : "none",
                        outlineOffset: 1,
                        transition: "transform 0.1s ease",
                      }}
                    />
                  </TooltipTrigger>
                  <TooltipContent>{c.label}</TooltipContent>
                </Tooltip>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Stroke width */}
      <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
        {WIDTHS.map((w) => (
          <Tooltip key={w.value}>
            <TooltipTrigger asChild>
              <button
                onClick={() => onWidthChange(w.value)}
                data-testid={`btn-width-${w.label.toLowerCase()}`}
                aria-label={`${w.label} stroke`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 34,
                  height: 34,
                  borderRadius: 7,
                  border: "1.5px solid",
                  borderColor: width === w.value ? "hsl(var(--primary))" : "transparent",
                  background: width === w.value ? "hsl(var(--primary) / 0.08)" : "transparent",
                  cursor: "pointer",
                  minHeight: 34,
                  minWidth: 34,
                }}
              >
                <span style={{
                  display: "block",
                  width: 16,
                  height: Math.max(1.5, w.value * 0.8),
                  background: width === w.value ? "hsl(var(--primary))" : "hsl(var(--ink-muted))",
                  borderRadius: 99,
                }} />
              </button>
            </TooltipTrigger>
            <TooltipContent>{w.label}</TooltipContent>
          </Tooltip>
        ))}
      </div>

      <div style={{ width: 1, height: 20, background: "hsl(var(--border))", margin: "0 4px" }} />

      {/* Undo */}
      <ToolBtn
        label="Undo last stroke"
        onClick={onUndo}
        testId="btn-ink-undo"
        disabled={strokeCount === 0}
      >
        <Undo2 size={15} />
      </ToolBtn>

      {/* Clear */}
      <ToolBtn
        label="Clear all ink"
        onClick={onClear}
        testId="btn-ink-clear"
        disabled={strokeCount === 0}
      >
        <Trash2 size={15} />
      </ToolBtn>

      {/* Export canvas */}
      <ToolBtn
        label="Save as image"
        onClick={onExport}
        testId="btn-ink-export"
        disabled={strokeCount === 0}
      >
        <Download size={15} />
      </ToolBtn>

      {/* Stroke count badge */}
      {strokeCount > 0 && (
        <span style={{
          marginLeft: "auto",
          fontFamily: "var(--font-body)",
          fontSize: "0.7rem",
          color: "hsl(var(--ink-faint))",
          whiteSpace: "nowrap",
        }}>
          {strokeCount} stroke{strokeCount !== 1 ? "s" : ""}
        </span>
      )}


    </div>
  );
}

// ── Small reusable toolbar button ──────────────────────────────────────────
function ToolBtn({
  active,
  label,
  onClick,
  testId,
  disabled,
  children,
}: {
  active?: boolean;
  label: string;
  onClick: () => void;
  testId?: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={onClick}
          data-testid={testId}
          aria-label={label}
          disabled={disabled}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 34,
            height: 34,
            borderRadius: 7,
            border: "1.5px solid",
            borderColor: active ? "hsl(var(--primary))" : "transparent",
            background: active ? "hsl(var(--primary) / 0.1)" : "transparent",
            color: active ? "hsl(var(--primary))" : disabled ? "hsl(var(--ink-faint))" : "hsl(var(--ink-muted))",
            cursor: disabled ? "not-allowed" : "pointer",
            minHeight: 34,
            minWidth: 34,
            opacity: disabled ? 0.4 : 1,
          }}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
