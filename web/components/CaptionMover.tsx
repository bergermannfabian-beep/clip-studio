"use client";
import { Move } from "lucide-react";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { Point } from "../lib/types";

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
/** Bleibt so weit im Bild, dass auch breite Zeilen nicht abgeschnitten werden. Nahe der Mitte rastet es ein. */
export const inFrame = ({ x, y }: Point): Point => ({ x: Math.abs(x - 0.5) < 0.02 ? 0.5 : Number(clamp(x, 0.38, 0.62).toFixed(3)), y: Number(clamp(y, 0.06, 0.94).toFixed(3)) });

/** Rahmen über der Vorschau, an dem sich die Untertitel mit Maus, Finger oder Pfeiltasten verschieben lassen. */
export function CaptionMover({ at, onMove, onCommit }: { at: Point; onMove: (p: Point) => void; onCommit: (p: Point) => void }) {
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: Point; last: Point } | null>(null);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: at, last: at };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current, box = area.current?.getBoundingClientRect();
    if (!d || !box) return;
    d.last = inFrame({ x: d.from.x + (e.clientX - d.x) / box.width, y: d.from.y + (e.clientY - d.y) / box.height });
    onMove(d.last);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d && (d.last.x !== d.from.x || d.last.y !== d.from.y)) onCommit(d.last);
  };
  const key = (e: KeyboardEvent) => {
    const step = ({ ArrowUp: [0, -0.01], ArrowDown: [0, 0.01], ArrowLeft: [-0.025, 0], ArrowRight: [0.025, 0] } as Record<string, [number, number]>)[e.key];
    if (!step) return;
    e.preventDefault();
    onCommit(inFrame({ x: at.x + step[0], y: at.y + step[1] }));
  };
  return (
    <div ref={area} className="pointer-events-none absolute inset-0 overflow-hidden rounded-[14px]">
      <div role="slider" tabIndex={0} aria-label="Untertitel verschieben" aria-orientation="vertical" aria-valuemin={6} aria-valuemax={94} aria-valuenow={Math.round((1 - at.y) * 100)} aria-valuetext={`${Math.round((1 - at.y) * 100)} Prozent über dem unteren Rand`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
        className="pointer-events-auto absolute h-[12%] w-[76%] -translate-x-1/2 -translate-y-1/2 cursor-move touch-none rounded-lg border-2 border-dashed border-aqua"
        style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}>
        <span className="absolute -top-3.5 left-1/2 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full bg-aqua px-2.5 text-xs font-semibold text-deep select-none"><Move size={14} /> Untertitel</span>
      </div>
    </div>
  );
}
