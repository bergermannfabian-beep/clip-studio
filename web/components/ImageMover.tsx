"use client";
import { useEffect, useRef, type PointerEvent } from "react";
import type { Clip, Part, Preset, Rect, View } from "../lib/types";
import { fields, fitScale, placeImage, viewOf } from "../remotion/timeline";
import { Button, Slider } from "./ui";

type Field = { part: Part; label: string; top: number; height: number; rect: Rect };
const MAX = 5;
const smallest = (clip: Clip, f: Field) => Math.max(0.05, Math.min(1, fitScale(clip, f.rect, 1080, f.height)) * 0.5);
/** Vergrößert um die Bildmitte: Was in der Mitte steht, bleibt dort. */
const resize = (clip: Clip, f: Field, v: View, s: number): View => {
  const next = Math.min(MAX, Math.max(smallest(clip, f), s));
  const { view } = placeImage(clip, f.rect, 1080, f.height, { s: next, x: (v.x * next) / v.s, y: (v.y * next) / v.s });
  return round(view);
};
const round = ({ s, x, y }: View): View => ({ s: Number(s.toFixed(4)), x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) });

type Change = (part: Part, view: View) => void;

function Area({ clip, field, view, active, onSelect, onMove, onCommit }: { clip: Clip; field: Field; view: View; active: boolean; onSelect: () => void; onMove: Change; onCommit: Change }) {
  const box = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const now = useRef(view);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  now.current = view;
  const latest = useRef({ clip, field, onMove, onCommit });
  latest.current = { clip, field, onMove, onCommit };

  const move = (next: View) => { now.current = next; onMove(field.part, next); };
  useEffect(() => { // React hört auf das Mausrad nur passiv, dann würde die Seite mitscrollen
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const l = latest.current;
      const next = resize(l.clip, l.field, now.current, now.current.s * Math.exp(-e.deltaY * 0.0012));
      now.current = next;
      l.onMove(l.field.part, next);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => latest.current.onCommit(l.field.part, next), 350);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    onSelect();
  };
  const drag = (e: PointerEvent) => {
    const old = fingers.current.get(e.pointerId);
    if (!old) return;
    const px = box.current!.parentElement!.getBoundingClientRect().width / 1080;
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) { // zwei Finger: Größe
      const before = Math.hypot(old.x - other.x, old.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 5) move(resize(clip, field, now.current, (now.current.s * after) / before));
    } else {
      const v = now.current;
      move(round(placeImage(clip, field.rect, 1080, field.height, { s: v.s, x: v.x + (e.clientX - old.x) / px / 1080, y: v.y + (e.clientY - old.y) / px / field.height }).view));
    }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: PointerEvent) => {
    if (fingers.current.delete(e.pointerId) && !fingers.current.size) onCommit(field.part, now.current);
  };
  const last = field.top + field.height === 1920;
  return (
    <div ref={box} onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up}
      className={`absolute inset-x-0 cursor-move touch-none border-2 border-dashed ${active ? "border-aqua" : "border-transparent hover:border-aqua/50"}`}
      style={{ top: `${(field.top / 1920) * 100}%`, bottom: last ? 64 : `${(1 - (field.top + field.height) / 1920) * 100}%` }}>
      {active ? <span className="absolute top-1.5 left-1.5 rounded-full bg-aqua px-2.5 py-1 text-xs font-semibold text-deep select-none">{field.label} {Math.round(view.s * 100)} %</span> : null}
    </div>
  );
}

/** Liegt über der Vorschau: ziehen verschiebt, Mausrad oder zwei Finger ändern die Größe. */
export function ImageMover({ clip, preset, part, onSelect, onMove, onCommit }: { clip: Clip; preset: Preset; part: Part; onSelect: (p: Part) => void; onMove: Change; onCommit: Change }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[14px] [&>*]:pointer-events-auto">
      {fields(clip, preset).map((f) => <Area key={f.part} {...{ clip, onMove, onCommit }} field={f} view={viewOf(clip, preset, f.part)} active={f.part === part} onSelect={() => onSelect(f.part)} />)}
    </div>
  );
}

export function ImageControls({ clip, preset, part, onSelect, onMove, onCommit, onAll }: { clip: Clip; preset: Preset; part: Part; onSelect: (p: Part) => void; onMove: Change; onCommit: Change; onAll: () => void }) {
  const list = fields(clip, preset);
  const field = list.find((f) => f.part === part) ?? list[0];
  const view = viewOf(clip, preset, field.part);
  const fit = fitScale(clip, field.rect, 1080, field.height);
  const commit = () => onCommit(field.part, view);
  const whole = () => {
    const h = placeImage(clip, field.rect, 1080, field.height, { s: fit, x: 0, y: 0 }).height;
    const w = (h * clip.width) / clip.height;
    onCommit(field.part, round({ s: fit, x: ((field.rect.x + field.rect.w / 2 - 0.5) * w) / 1080, y: ((field.rect.y + field.rect.h / 2 - 0.5) * h) / field.height }));
  };
  return (
    <div className="mt-3 rounded-xl bg-panel p-3.5">
      {list.length > 1 ? (
        <div className="mb-3 flex gap-1" role="group" aria-label="Bildteil">
          {list.map((f) => <button key={f.part} type="button" aria-pressed={f.part === field.part} onClick={() => onSelect(f.part)} className={`h-10 flex-1 rounded-lg text-sm font-semibold ${f.part === field.part ? "bg-aqua text-deep" : "bg-deep text-mute"}`}>{f.label}</button>)}
        </div>
      ) : null}
      <div onPointerUp={commit} onKeyUp={commit}>
        <Slider label={`Größe ${field.label}`} value={view.s * 100} min={Math.floor(smallest(clip, field) * 100)} max={MAX * 100} step={1} unit=" %" onChange={(v) => onMove(field.part, resize(clip, field, view, v / 100))} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button onClick={whole}>Ganzes Bild</Button>
        <Button onClick={() => onCommit(field.part, { s: 1, x: 0, y: 0 })}>Zurücksetzen</Button>
        <Button onClick={onAll}>Für alle Clips übernehmen</Button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-mute">Im Bild ziehen verschiebt den Ausschnitt, Mausrad oder zwei Finger ändern die Größe. „Für alle Clips“ gilt auch für neue Clips mit dem Style „{preset.name}“.</p>
    </div>
  );
}
