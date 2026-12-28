"use client";
import { X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { message, upload } from "../lib/api";
import type { Preset } from "../lib/types";
import { outroOf } from "../remotion/timeline";
import { FONTS } from "../remotion/fonts";
import { Button, Field, Input, Notice, Select, Slider, Toggle } from "./ui";

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset className="border-t border-line py-5">
    <legend className="float-left mb-4 w-full text-base font-semibold">{title}</legend>
    <div className="clear-both grid gap-4 sm:grid-cols-2">{children}</div>
  </fieldset>
);

const Color = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <Field label={label}>
    <span className="flex h-10 items-center gap-3 rounded-lg border border-line bg-deep px-2">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-7 w-10 bg-transparent" />
      {value}
    </span>
  </Field>
);

function FilePick({ label, value, accept, onChange }: { label: string; value: string; accept: string; onChange: (v: string) => void }) {
  const [error, setError] = useState("");
  const [share, setShare] = useState<number | null>(null);
  const pick = async (file?: File) => {
    if (!file) return;
    setError("");
    setShare(0);
    try { onChange((await upload<{ file: string }>(`assets?name=${encodeURIComponent(file.name)}`, file, setShare)).file); }
    catch (e) { setError(message(e)); }
    setShare(null);
  };
  return (
    <div className="text-sm">
      <span className="mb-1.5 block text-mute">{label}</span>
      {value ? (
        <span className="flex h-10 items-center justify-between gap-2 rounded-lg bg-deep pl-3">
          <span className="truncate">{value}</span>
          <button type="button" className="grid size-10 shrink-0 place-items-center text-mute hover:text-text" aria-label={`${label} entfernen`} onClick={() => onChange("")}><X size={16} /></button>
        </span>
      ) : (
        <label className="flex h-10 items-center justify-center rounded-lg border border-dashed border-line text-mute focus-within:border-aqua hover:text-text">
          {share === null ? "Datei wählen" : `Lädt ${Math.round(share * 100)} %`}
          <input type="file" accept={accept} className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      )}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}

export function PresetForm({ preset, onChange }: { preset: Preset; onChange: (p: Preset) => void }) {
  const set = <K extends "layout" | "captions" | "pacing" | "brand" | "hook" | "audio" | "export" | "outro">(key: K, patch: Partial<Preset[K]>) =>
    onChange({ ...preset, [key]: { ...preset[key], ...patch } });
  const outro = outroOf(preset);
  const { layout, captions, pacing, brand, hook, audio } = preset;
  return (
    <div>
      <Group title="Layout">
        <Field label="Aufteilung">
          <Select value={layout.mode} onChange={(e) => set("layout", { mode: e.target.value as "split" | "crop" })}>
            <option value="split">Split-Screen: Facecam oben, Gameplay unten</option>
            <option value="crop">Ganzes Bild mit Face-Tracking</option>
          </Select>
        </Field>
        {layout.mode === "split" ? <Slider label="Höhe der Facecam" value={layout.faceShare * 100} min={25} max={60} step={1} unit=" %" onChange={(v) => set("layout", { faceShare: v / 100 })} /> : null}
        {(layout.mode === "split" ? [["face", "Bildgröße Facecam"], ["game", "Bildgröße Gameplay"]] as const : [["full", "Bildgröße"]] as const).map(([part, label]) => {
          const view = layout.view?.[part] ?? { s: 1, x: 0, y: 0 };
          return <Slider key={part} label={label} value={view.s * 100} min={10} max={500} step={1} unit=" %" onChange={(v) => set("layout", { view: { ...layout.view, [part]: { s: v / 100, x: (view.x * v) / 100 / view.s, y: (view.y * v) / 100 / view.s } } })} />;
        })}
      </Group>
      <Group title="Untertitel">
        <Toggle label="Untertitel anzeigen" checked={captions.enabled} onChange={(enabled) => set("captions", { enabled })} />
        <Toggle label="Aktives Wort poppt auf" checked={captions.pop} onChange={(pop) => set("captions", { pop })} />
        <Field label="Schrift"><Select value={captions.font} onChange={(e) => set("captions", { font: e.target.value })}>{Object.keys(FONTS).map((f) => <option key={f}>{f}</option>)}</Select></Field>
        <Toggle label="Alles in Großbuchstaben" checked={captions.uppercase} onChange={(uppercase) => set("captions", { uppercase })} />
        <Slider label="Größe" value={captions.size} min={48} max={140} step={2} unit=" px" onChange={(size) => set("captions", { size })} />
        <Slider label="Wörter pro Einblendung" value={captions.maxWords} min={1} max={6} step={1} onChange={(maxWords) => set("captions", { maxWords })} />
        {captions.pos ? (
          <div>
            <Slider label="Höhe im Bild" value={(1 - captions.pos.y) * 100} min={6} max={94} step={1} unit=" %" onChange={(v) => set("captions", { pos: { ...captions.pos!, y: 1 - v / 100 } })} />
            <Button tone="quiet" className="-ml-2" onClick={() => set("captions", { pos: null })}>Automatisch platzieren</Button>
          </div>
        ) : <Slider label="Abstand vom unteren Rand" value={captions.bottomPct} min={6} max={94} step={1} unit=" %" onChange={(bottomPct) => set("captions", { bottomPct })} />}
        <Slider label="Kontur" value={captions.outline} min={0} max={10} step={1} unit=" px" onChange={(outline) => set("captions", { outline })} />
        <Color label="Textfarbe" value={captions.color} onChange={(color) => set("captions", { color })} />
        <Color label="Aktives Wort" value={captions.activeColor} onChange={(activeColor) => set("captions", { activeColor })} />
        <Color label="Konturfarbe" value={captions.outlineColor} onChange={(outlineColor) => set("captions", { outlineColor })} />
      </Group>
      <Group title="Tempo und Schnitt">
        <Toggle label="Sprechpausen herausschneiden" checked={pacing.removeSilence} onChange={(removeSilence) => set("pacing", { removeSilence })} />
        <Slider label="Pausen kürzen ab" value={pacing.maxPauseSec} min={0.25} max={1.5} step={0.05} digits={2} unit=" s" onChange={(maxPauseSec) => set("pacing", { maxPauseSec })} />
        <Toggle label="Zoom-Schnitte" checked={pacing.zoom} onChange={(zoom) => set("pacing", { zoom })} />
        <Slider label="Zoom-Stärke" value={pacing.zoomFactor} min={1.02} max={1.3} step={0.01} digits={2} unit="x" onChange={(zoomFactor) => set("pacing", { zoomFactor })} />
        <Slider label="Zoom-Wechsel alle" value={pacing.zoomEverySec} min={2} max={10} step={0.5} digits={1} unit=" s" onChange={(zoomEverySec) => set("pacing", { zoomEverySec })} />
        <span className="hidden sm:block" />
        <Toggle label="Whoosh bei großen Sprüngen" checked={pacing.sfx} onChange={(sfx) => set("pacing", { sfx })} />
        <Slider label="Lautstärke Whoosh" value={pacing.sfxVolume * 100} min={5} max={100} step={5} unit=" %" onChange={(v) => set("pacing", { sfxVolume: v / 100 })} />
      </Group>
      <Group title="Marke">
        <Color label="Primärfarbe" value={brand.primary} onChange={(primary) => set("brand", { primary })} />
        <Color label="Akzentfarbe" value={brand.accent} onChange={(accent) => set("brand", { accent })} />
        <Color label="Grundfarbe" value={brand.ground} onChange={(ground) => set("brand", { ground })} />
        <Field label="Wasserzeichen-Text"><Input value={brand.watermarkText} maxLength={30} placeholder="z. B. @deinkanal" onChange={(e) => set("brand", { watermarkText: e.target.value })} /></Field>
        <FilePick label="Wasserzeichen-Logo (statt Text)" value={brand.watermarkImage} accept=".png,.webp,.jpg,.jpeg" onChange={(watermarkImage) => set("brand", { watermarkImage })} />
        <Slider label="Deckkraft Wasserzeichen" value={brand.watermarkOpacity * 100} min={10} max={100} step={5} unit=" %" onChange={(v) => set("brand", { watermarkOpacity: v / 100 })} />
      </Group>
      <Group title="Hook-Banner">
        <Toggle label="Banner am Anfang zeigen" checked={hook.enabled} onChange={(enabled) => set("hook", { enabled })} />
        <Slider label="Dauer" value={hook.seconds} min={1} max={6} step={0.5} digits={1} unit=" s" onChange={(seconds) => set("hook", { seconds })} />
      </Group>
      <Group title="Abspann mit Logo">
        <Toggle label="Nach jedem Clip zeigen (3,4 s)" checked={outro.enabled} onChange={(enabled) => set("outro", { enabled })} />
        <Slider label="Lautstärke Abspann" value={outro.volume * 100} min={0} max={100} step={5} unit=" %" onChange={(v) => set("outro", { volume: v / 100 })} />
        <Field label="Satz über dem Knopf"><Input value={outro.headline} maxLength={40} onChange={(e) => set("outro", { headline: e.target.value })} /></Field>
        <span className="hidden sm:block" />
        <Field label="Knopf vor dem Klick" hint="Für TikTok passt „Folgen“."><Input value={outro.button} maxLength={18} onChange={(e) => set("outro", { button: e.target.value })} /></Field>
        <Field label="Knopf nach dem Klick" hint="Für TikTok passt „Gefolgt“."><Input value={outro.done} maxLength={18} onChange={(e) => set("outro", { done: e.target.value })} /></Field>
      </Group>
      <Group title="Ton und Export">
        <Slider label="Ziel-Lautheit" value={audio.lufs} min={-20} max={-10} step={1} unit=" LUFS" onChange={(lufs) => set("audio", { lufs })} />
        <Field label="Bildrate"><Select value={preset.export.fps} onChange={(e) => set("export", { fps: Number(e.target.value) as 30 | 60 })}><option value={30}>30 fps</option><option value={60}>60 fps (Render dauert doppelt so lang)</option></Select></Field>
        <FilePick label="Hintergrundmusik (nur im Export hörbar)" value={audio.musicFile} accept=".mp3,.wav,.m4a,.ogg" onChange={(musicFile) => set("audio", { musicFile })} />
        <Slider label="Lautstärke Musik" value={audio.musicDb} min={-40} max={-14} step={1} unit=" dB" onChange={(musicDb) => set("audio", { musicDb })} />
      </Group>
    </div>
  );
}
