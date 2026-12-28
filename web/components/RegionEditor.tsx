"use client";
import { useRef, useState } from "react";
import type { Clip, Preset, Rect } from "../lib/types";
import { defaultGameRect } from "../remotion/timeline";

/** Legt auf dem Originalbild fest, welcher Ausschnitt oben (Facecam) und unten (Gameplay) landet. */
export function RegionEditor({ clip, preset, onChange }: {
  clip: Clip; preset: Preset; onChange: (patch: { faceRect?: Rect; gameRect?: Rect }) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const share = preset.layout.faceShare;
  const source = clip.width / clip.height;
  const aspects = { face: 1080 / (1920 * share), game: 1080 / (1920 * (1 - share)) };
  const [draft, setDraft] = useState<{ kind: "face" | "game"; rect: Rect } | null>(null);
  const start = useRef<{ x: number; y: number; rect: Rect; size: boolean } | null>(null);

  const saved = {
    face: clip.faceRect ?? { x: 0.72, y: 0.7, w: 0.26, h: (0.26 * source) / aspects.face },
    game: clip.gameRect ?? defaultGameRect(clip, preset),
  };

  const area = (kind: "face" | "game", label: string, color: string) => {
    const rect = draft?.kind === kind ? draft.rect : saved[kind];
    const begin = (e: React.PointerEvent, size: boolean) => {
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      start.current = { x: e.clientX, y: e.clientY, rect, size };
      setDraft({ kind, rect });
    };
    const drag = (e: React.PointerEvent) => {
      const s = start.current;
      if (!s || draft?.kind !== kind) return;
      const frame = box.current!.getBoundingClientRect();
      const dx = (e.clientX - s.x) / frame.width;
      const dy = (e.clientY - s.y) / frame.height;
      const ratio = source / aspects[kind]; // h = w * ratio
      if (s.size) {
        const w = Math.max(0.05, Math.min(s.rect.w + dx, 1 - s.rect.x, (1 - s.rect.y) / ratio));
        setDraft({ kind, rect: { ...s.rect, w, h: w * ratio } });
      } else {
        const h = Math.min(1, s.rect.h);
        setDraft({ kind, rect: { ...s.rect, h, x: Math.max(0, Math.min(1 - s.rect.w, s.rect.x + dx)), y: Math.max(0, Math.min(1 - h, s.rect.y + dy)) } });
      }
    };
    const drop = () => {
      if (draft?.kind === kind) onChange(kind === "face" ? { faceRect: draft.rect } : { gameRect: draft.rect });
      setDraft(null);
      start.current = null;
    };
    return (
      <div
        className="absolute cursor-move touch-none border-2"
        style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%`, borderColor: color }}
        onPointerDown={(e) => begin(e, false)} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop}
      >
        <span className="absolute top-0 left-0 px-1.5 py-0.5 text-[11px] font-semibold text-deep" style={{ background: color }}>{label}</span>
        <span
          className="absolute right-0 bottom-0 size-4 touch-none cursor-nwse-resize rounded-tl-md" style={{ background: color }}
          aria-hidden onPointerDown={(e) => begin(e, true)} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop}
        />
      </div>
    );
  };

  return (
    <div>
      <div ref={box} className="relative overflow-hidden rounded-lg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/media/${clip.poster}`} alt="Standbild aus dem Original" className="block w-full" draggable={false} />
        {area("game", "Gameplay", "#5CE1D0")}
        {area("face", "Facecam", "#FF8A70")}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-mute">Rahmen verschieben oder an der Ecke unten rechts größer ziehen.</p>
    </div>
  );
}
