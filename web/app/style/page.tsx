"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PresetForm } from "../../components/PresetForm";
import { Button, Field, Input, Notice, Toggle } from "../../components/ui";
import { api, message } from "../../lib/api";
import type { Clip, Preset, PresetBook, Project } from "../../lib/types";

const Preview = dynamic(() => import("../../components/Preview"), { ssr: false, loading: () => <div className="aspect-9/16 w-full rounded-xl bg-panel" /> });

export default function StylePage() {
  const [book, setBook] = useState<PresetBook | null>(null);
  const [saved, setSaved] = useState("");
  const [current, setCurrent] = useState("");
  const [clip, setClip] = useState<Clip | null>(null);
  const [back, setBack] = useState("");
  const [safeZone, setSafeZone] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    setBack(query.get("project") ?? "");
    api<PresetBook>("presets").then((b) => {
      setBook(b);
      setSaved(JSON.stringify(b));
      setCurrent(b.presets.some((p) => p.id === query.get("preset")) ? query.get("preset")! : b.defaultPresetId);
    }).catch((e) => setError(message(e)));
    // Vorschau mit einem echten Clip, falls es einen gibt
    void (async () => {
      const pid = query.get("project") ?? (await api<Project[]>("projects")).find((p) => p.status === "done")?.id;
      if (!pid) return;
      const { clips } = await api<{ clips: Clip[] }>(`projects/${pid}`);
      setClip(clips.find((c) => c.id === query.get("clip")) ?? clips.find((c) => c.status === "ready") ?? null);
    })().catch(() => undefined);
  }, []);

  const dirty = !!book && JSON.stringify(book) !== saved;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!book) return <main className="p-6 text-mute">{error ? <Notice tone="error">{error}</Notice> : "Styles werden geladen"}</main>;
  const preset = book.presets.find((p) => p.id === current) ?? book.presets[0];
  const change = (next: Preset) => setBook({ ...book, presets: book.presets.map((p) => (p.id === next.id ? next : p)) });
  const add = () => {
    const copy = { ...structuredClone(preset), id: `style-${Date.now().toString(36)}`, name: `${preset.name} Kopie` };
    setBook({ ...book, presets: [...book.presets, copy] });
    setCurrent(copy.id);
  };
  const remove = () => {
    if (!confirm(`Style „${preset.name}“ löschen?`)) return;
    const presets = book.presets.filter((p) => p.id !== preset.id);
    setBook({ defaultPresetId: preset.id === book.defaultPresetId ? presets[0].id : book.defaultPresetId, presets });
    setCurrent(presets[0].id);
  };
  const save = async () => {
    try { const b = await api<PresetBook>("presets", "PUT", book); setBook(b); setSaved(JSON.stringify(b)); setError(""); } catch (e) { setError(message(e)); }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Styles</h1>
        <div className="flex items-center gap-2">
          {back ? <Link href={`/project/${back}`} className="px-3 text-sm font-semibold text-mute hover:text-text">Zurück zum Clip</Link> : null}
          <Button tone="main" disabled={!dirty} onClick={save}>{dirty ? "Änderungen speichern" : "Gespeichert"}</Button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {book.presets.map((p) => (
          <button key={p.id} type="button" aria-pressed={p.id === preset.id} onClick={() => setCurrent(p.id)} className={`flex min-h-10 items-center gap-2.5 rounded-lg px-3.5 text-sm font-medium ${p.id === preset.id ? "bg-raised" : "bg-panel text-mute hover:text-text"}`}>
            <span className="flex overflow-hidden rounded-sm" aria-hidden>{[p.captions.activeColor, p.brand.accent].map((c, i) => <span key={i} className="h-4 w-2" style={{ background: c }} />)}</span>
            {p.name}{p.id === book.defaultPresetId ? " (Standard)" : ""}
          </button>
        ))}
        <Button tone="quiet" onClick={add}>Als neuen Style kopieren</Button>
      </div>
      {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}
      <div className="mt-6 grid gap-8 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="order-2 md:order-1">
          <div className="mb-5 flex flex-wrap items-end gap-3">
            <div className="min-w-52 flex-1"><Field label="Name"><Input value={preset.name} maxLength={40} onChange={(e) => change({ ...preset, name: e.target.value })} /></Field></div>
            {preset.id !== book.defaultPresetId ? <Button onClick={() => setBook({ ...book, defaultPresetId: preset.id })}>Als Standard setzen</Button> : null}
            {book.presets.length > 1 ? <Button tone="quiet" onClick={remove}>Löschen</Button> : null}
          </div>
          <PresetForm preset={preset} onChange={change} />
        </div>
        <div className="order-1 mx-auto w-full max-w-[260px] md:order-2 md:max-w-none">
          <div className="md:sticky md:top-6">
            <Preview clip={preset.layout.mode === "split" && !clip?.faceRect ? null : clip} preset={preset} safeZone={safeZone} />
            <div className="mt-2"><Toggle label="Verdeckte Bereiche zeigen" checked={safeZone} onChange={setSafeZone} /></div>
          </div>
        </div>
      </div>
    </main>
  );
}
