import { useRef, useEffect, useCallback, useState, forwardRef, useImperativeHandle } from "react";

// ── Types ──────────────────────────────────────────────────────────────────
export type ToolType = "pen" | "highlighter" | "eraser";

export interface InkPoint {
  x: number;
  y: number;
  pressure: number; // 0–1
  tilt: number;     // 0–1 (tiltX/tiltY combined)
  time: number;
}

export interface InkStroke {
  id: string;
  tool: ToolType;
  color: string;
  width: number;
  opacity: number;
  points: InkPoint[];
}

export interface InkCanvasHandle {
  clear: () => void;
  undo: () => void;
  getStrokes: () => InkStroke[];
  loadStrokes: (strokes: InkStroke[]) => void;
  exportPNG: () => string | null;
}

interface InkCanvasProps {
  tool: ToolType;
  color: string;
  width: number;
  opacity: number;
  active: boolean;
  onStrokesChange?: (strokes: InkStroke[]) => void;
}

// ── Helpers ────────────────────────────────────────────────────────────────

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function getCurvePoints(pts: InkPoint[]): InkPoint[] {
  if (pts.length < 2) return pts;
  // Simple Douglas-Peucker-style simplify + spline
  return pts;
}

/**
 * Draw a smooth stroke using quadratic bezier curves.
 * Variable width based on pressure.
 */
function drawStroke(ctx: CanvasRenderingContext2D, stroke: InkStroke) {
  const pts = stroke.points;
  if (pts.length < 2) {
    // Single dot
    if (pts.length === 1) {
      ctx.save();
      ctx.globalAlpha = stroke.opacity;
      ctx.fillStyle = stroke.color;
      ctx.beginPath();
      const r = stroke.width * 0.5 * (pts[0].pressure * 0.6 + 0.4);
      ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    return;
  }

  if (stroke.tool === "highlighter") {
    // Highlighter: fat, semi-transparent, no pressure variation
    ctx.save();
    ctx.globalAlpha = stroke.opacity;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.lineCap = "square";
    ctx.lineJoin = "round";
    ctx.globalCompositeOperation = "multiply";
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Pen: variable-width stroke segments
  ctx.save();
  ctx.globalAlpha = stroke.opacity;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = stroke.color;
  ctx.globalCompositeOperation = stroke.tool === "eraser" ? "destination-out" : "source-over";

  // Draw as series of segments with width from pressure
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    // Pressure lerp: give more weight to current pressure
    const pressure = prev.pressure * 0.4 + curr.pressure * 0.6;
    const lw = stroke.width * (pressure * 0.6 + 0.4);

    ctx.lineWidth = lw;
    ctx.beginPath();
    if (i === 1) {
      ctx.moveTo(prev.x, prev.y);
    } else {
      const mpx = (pts[i - 2].x + prev.x) / 2;
      const mpy = (pts[i - 2].y + prev.y) / 2;
      ctx.moveTo(mpx, mpy);
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) / 2, (prev.y + curr.y) / 2);
      ctx.stroke();
      continue;
    }
    ctx.lineTo(curr.x, curr.y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Redraw all strokes onto the canvas from scratch.
 */
function redrawAll(ctx: CanvasRenderingContext2D, strokes: InkStroke[], w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  for (const stroke of strokes) {
    drawStroke(ctx, stroke);
  }
}

// ── Component ──────────────────────────────────────────────────────────────

const InkCanvas = forwardRef<InkCanvasHandle, InkCanvasProps>(
  ({ tool, color, width, opacity, active, onStrokesChange }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const strokesRef = useRef<InkStroke[]>([]);
    const currentStrokeRef = useRef<InkStroke | null>(null);
    const isDrawingRef = useRef(false);
    const resizeObserverRef = useRef<ResizeObserver | null>(null);

    // Expose handle
    useImperativeHandle(ref, () => ({
      clear() {
        strokesRef.current = [];
        const c = canvasRef.current;
        if (c) {
          const ctx = c.getContext("2d");
          if (ctx) ctx.clearRect(0, 0, c.width, c.height);
        }
        onStrokesChange?.([]);
      },
      undo() {
        if (strokesRef.current.length === 0) return;
        strokesRef.current = strokesRef.current.slice(0, -1);
        const c = canvasRef.current;
        if (c) {
          const ctx = c.getContext("2d");
          if (ctx) redrawAll(ctx, strokesRef.current, c.width, c.height);
        }
        onStrokesChange?.(strokesRef.current);
      },
      getStrokes() {
        return strokesRef.current;
      },
      loadStrokes(strokes) {
        strokesRef.current = strokes;
        const c = canvasRef.current;
        if (c) {
          const ctx = c.getContext("2d");
          if (ctx) redrawAll(ctx, strokes, c.width, c.height);
        }
      },
      exportPNG() {
        return canvasRef.current?.toDataURL("image/png") ?? null;
      },
    }));

    // Resize canvas to match container, preserving strokes
    const resizeCanvas = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const container = canvas.parentElement;
      if (!container) return;
      const dpr = window.devicePixelRatio || 1;
      const w = container.clientWidth;
      const h = container.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.scale(dpr, dpr);
        redrawAll(ctx, strokesRef.current, w, h);
      }
    }, []);

    useEffect(() => {
      resizeCanvas();
      resizeObserverRef.current = new ResizeObserver(resizeCanvas);
      if (canvasRef.current?.parentElement) {
        resizeObserverRef.current.observe(canvasRef.current.parentElement);
      }
      return () => resizeObserverRef.current?.disconnect();
    }, [resizeCanvas]);

    // ── Pointer event handlers ─────────────────────────────────────────────

    const getPoint = useCallback((e: PointerEvent): InkPoint => {
      const canvas = canvasRef.current!;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      // pressure: Apple Pencil sends real values; mouse/touch fallback = 0.5
      const pressure = e.pressure > 0 ? e.pressure : 0.5;
      // tilt magnitude
      const tilt = Math.min(1, Math.sqrt(e.tiltX ** 2 + e.tiltY ** 2) / 90);
      return { x, y, pressure, tilt, time: e.timeStamp };
    }, []);

    const onPointerDown = useCallback(
      (e: PointerEvent) => {
        if (!active) return;
        // Only respond to stylus (pen) or mouse; ignore finger if pen is active
        // Allow mouse for desktop testing
        if (e.pointerType === "touch") return;
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        isDrawingRef.current = true;

        const toolOpacity = tool === "highlighter" ? 0.35 : tool === "eraser" ? 1 : opacity;
        const toolWidth = tool === "eraser" ? width * 3 : width;

        currentStrokeRef.current = {
          id: uid(),
          tool,
          color: tool === "eraser" ? "#000000" : color,
          width: toolWidth,
          opacity: toolOpacity,
          points: [getPoint(e)],
        };

        // Draw single dot immediately
        const canvas = canvasRef.current;
        if (canvas && currentStrokeRef.current) {
          const ctx = canvas.getContext("2d");
          if (ctx) drawStroke(ctx, currentStrokeRef.current);
        }
      },
      [active, tool, color, width, opacity, getPoint]
    );

    const onPointerMove = useCallback(
      (e: PointerEvent) => {
        if (!active || !isDrawingRef.current || !currentStrokeRef.current) return;
        if (e.pointerType === "touch") return;
        e.preventDefault();

        // Use getCoalescedEvents for smoother lines on iPad
        const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        for (const ev of events) {
          currentStrokeRef.current.points.push(getPoint(ev));
        }

        // Incremental redraw: redraw the last portion of this stroke
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext("2d");
          if (ctx) {
            // For performance: only redraw from second-to-last point
            const pts = currentStrokeRef.current.points;
            if (pts.length >= 2) {
              const mini: InkStroke = {
                ...currentStrokeRef.current,
                points: pts.slice(-3), // overlap slightly for smooth joins
              };
              drawStroke(ctx, mini);
            }
          }
        }
      },
      [active, getPoint]
    );

    const onPointerUp = useCallback(
      (e: PointerEvent) => {
        if (!isDrawingRef.current || !currentStrokeRef.current) return;
        if (e.pointerType === "touch") return;
        e.preventDefault();
        isDrawingRef.current = false;

        const finalStroke = currentStrokeRef.current;
        currentStrokeRef.current = null;

        // Full redraw to clean up incremental rendering artifacts
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext("2d");
          if (ctx) {
            const all = [...strokesRef.current, finalStroke];
            strokesRef.current = all;
            redrawAll(ctx, all, canvas.clientWidth, canvas.clientHeight);
          }
        }
        onStrokesChange?.(strokesRef.current);
      },
      [onStrokesChange]
    );

    // Attach pointer events directly to avoid React synthetic event lag
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      canvas.addEventListener("pointerdown", onPointerDown, { passive: false });
      canvas.addEventListener("pointermove", onPointerMove, { passive: false });
      canvas.addEventListener("pointerup", onPointerUp, { passive: false });
      canvas.addEventListener("pointercancel", onPointerUp, { passive: false });

      return () => {
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", onPointerUp);
        canvas.removeEventListener("pointercancel", onPointerUp);
      };
    }, [onPointerDown, onPointerMove, onPointerUp]);

    return (
      <canvas
        ref={canvasRef}
        data-testid="ink-canvas"
        style={{
          position: "absolute",
          inset: 0,
          touchAction: active ? "none" : "auto",
          cursor: active
            ? tool === "eraser"
              ? "cell"
              : "crosshair"
            : "text",
          pointerEvents: active ? "all" : "none",
          zIndex: active ? 10 : 0,
          // Prevent finger scroll from interfering when stylus is active
        }}
      />
    );
  }
);

InkCanvas.displayName = "InkCanvas";
export default InkCanvas;
