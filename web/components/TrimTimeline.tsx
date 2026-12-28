"use client";
import type { PlayerRef } from "@remotion/player";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { clock } from "../lib/api";
import type { Clip, Preset } from "../lib/types";
import { buildTimeline, outroFrames } from "../remotion/timeline";

const start0 = (c: Clip) => c.startSec - c.mediaStart;
const MIN = 3;
const MAX = 58;

/** Wellenform des Originals mit zwei Griffen. Herausgeschnittene Pausen sind abgedunkelt. */
export function TrimTimeline({ clip, preset, playerRef, onChange, onCommit }: {
  clip: Clip; preset: Preset; playerRef: RefObject<PlayerRef | null>;
  onChange: (start: number, end: number) => void; onCommit: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [head, setHead] = useState(start0(clip));
  const fps = preset.export.fps;
  const timeline = useMemo(() => buildTimeline(clip, preset, fps), [clip, preset, fps]);
  const total = clip.mediaDuration;
  const start = clip.startSec - clip.mediaStart;
  const end = clip.endSec - clip.mediaStart;
  const pct = (sec: number) => `${(sec / total) * 100}%`;

  useEffect(() => {
    // Der Player wird nachgeladen, deshalb wird seine Position abgefragt statt abonniert.
    const timer = setInterval(() => {
      const frame = playerRef.current?.getCurrentFrame() ?? 0;
      const s = timeline.segments.findLast((x) => frame >= x.from) ?? timeline.segments[0];
      setHead((s.source + Math.min(s.frames, frame - s.from)) / fps);
    }, 80);
    return () => clearInterval(timer);
  }, [timeline, fps, playerRef]);

  const move = (side: "start" | "end", sec: number) => {
    const limit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    if (side === "start") onChange(clip.mediaStart + limit(sec, Math.max(0, end - MAX), end - MIN), clip.endSec);
    else onChange(clip.startSec, clip.mediaStart + limit(sec, start + MIN, Math.min(total, start + MAX)));
  };
  const at = (x: number) => {
    const r = box.current!.getBoundingClientRect();
    return ((x - r.left) / r.width) * total;
  };
  const seek = (sec: number) => {
    const f = sec * fps;
    const s = timeline.segments.findLast((x) => f >= x.source) ?? timeline.segments[0];
    playerRef.current?.seekTo(Math.max(0, Math.min(timeline.frames - 1, Math.round(s.from + Math.min(s.frames - 1, Math.max(0, f - s.source))))));
  };
  const gaps = timeline.segments.slice(1).map((s, i) => {
    const before = timeline.segments[i];
    return [(before.source + before.frames) / fps, s.source / fps] as const;
  });

  const handle = (side: "start" | "end") => (
    <div
      role="slider"
      tabIndex={0}
      aria-label={side === "start" ? "Startpunkt" : "Endpunkt"}
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(side === "start" ? start : end)}
      aria-valuetext={clock(side === "start" ? clip.startSec : clip.endSec, true)}
      className="absolute inset-y-0 z-10 flex w-8 -translate-x-1/2 cursor-ew-resize touch-none justify-center"
      style={{ left: pct(side === "start" ? start : end) }}
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && move(side, at(e.clientX))}
      onPointerUp={onCommit}
      onKeyDown={(e) => {
        const step = e.key === "ArrowLeft" ? -0.1 : e.key === "ArrowRight" ? 0.1 : 0;
        if (!step) return;
        e.preventDefault();
        move(side, (side === "start" ? start : end) + step * (e.shiftKey ? 10 : 1));
      }}
      onKeyUp={(e) => e.key.startsWith("Arrow") && onCommit()}
    >
      <span className="h-full w-1.5 rounded-full bg-coral" />
    </div>
  );

  return (
    <div>
      <div className="mb-2 flex flex-wrap justify-between gap-x-4 text-sm text-mute">
        <span>{clock(clip.startSec, true)} bis {clock(clip.endSec, true)}</span>
        <span>
          Fertig {((timeline.frames + outroFrames(clip, preset, fps)) / fps).toFixed(1).replace(".", ",")} s
          {gaps.length ? `, ${gaps.length} ${gaps.length === 1 ? "Pause" : "Pausen"} entfernt` : ""}
        </span>
      </div>
      <div ref={box} className="relative h-20 rounded-lg bg-panel select-none" onPointerDown={(e) => seek(at(e.clientX))}>
        <svg className="absolute inset-0 size-full" viewBox={`0 0 ${clip.waveform.length} 100`} preserveAspectRatio="none" aria-hidden>
          {clip.waveform.map((v, i) => {
            const sec = ((i + 0.5) / clip.waveform.length) * total;
            const inside = sec >= start && sec <= end && !gaps.some(([a, b]) => sec > a && sec < b);
            const h = Math.max(4, v * 86);
            return <rect key={i} x={i + 0.15} width={0.7} y={50 - h / 2} height={h} fill={inside ? "#5CE1D0" : "#3A6B78"} />;
          })}
        </svg>
        <div className="absolute inset-y-0 border-y-2 border-coral" style={{ left: pct(start), width: pct(end - start) }} />
        <div className="absolute inset-y-0 w-0.5 bg-text" style={{ left: pct(Math.min(total, Math.max(0, head))) }} />
        {handle("start")}
        {handle("end")}
      </div>
    </div>
  );
}
