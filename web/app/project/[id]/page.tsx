"use client";
import type { PlayerRef } from "@remotion/player";
import { CalendarPlus, Download, Move, RotateCcw, Scaling } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CaptionMover, inFrame } from "../../../components/CaptionMover";
import { ChannelCard } from "../../../components/ChannelCard";
import { ImageControls, ImageMover } from "../../../components/ImageMover";
import { RegionEditor } from "../../../components/RegionEditor";
import { TrimTimeline } from "../../../components/TrimTimeline";
import { Bar, Button, CopyText, Field, Input, Notice, Select, Slider, Toggle } from "../../../components/ui";
import { api, clock, message } from "../../../lib/api";
import type { Channel, Clip, Part, Planner, Point, Preset, PresetBook, Project, View } from "../../../lib/types";
import { activeLayout, captionMode, captionPoint, cutsPauses, hasOutro, totalFrames } from "../../../remotion/timeline";

const Preview = dynamic(() => import("../../../components/Preview"), { ssr: false, loading: () => <div className="aspect-9/16 w-full rounded-xl bg-panel" /> });
const TABS = ["Text", "Style", "Veröffentlichen"] as const;
const rendering = (c: Clip) => c.render?.status === "queued" || c.render?.status === "running";

export default function Studio() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [book, setBook] = useState<PresetBook | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Text");
  const [safeZone, setSafeZone] = useState(false);
  const [tool, setTool] = useState<"captions" | "image" | null>(null);
  const [part, setPart] = useState<Part>("face");
  const moving = tool === "captions";
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState("");
  const player = useRef<PlayerRef | null>(null);
  const edits = useRef(0); // verhindert, dass eine alte Abfrage frische Änderungen überschreibt

  const load = useCallback(async () => {
    const before = edits.current;
    try {
      const data = await api<{ project: Project; clips: Clip[]; channel: Channel | null }>(`projects/${id}`);
      if (edits.current !== before) return;
      setProject(data.project);
      setClips(data.clips);
      setChannel(data.channel);
    } catch (e) { setError(message(e)); }
  }, [id]);
  useEffect(() => {
    void load();
    api<PresetBook>("presets").then(setBook).catch((e) => setError(message(e)));
  }, [load]);

  const working = project?.status === "running" || project?.status === "queued";
  const polling = working || channel?.checking || clips.some(rendering);
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(load, 1500);
    return () => clearInterval(timer);
  }, [polling, load]);

  const local = (cid: string, patch: Partial<Clip>) => {
    edits.current++;
    setClips((list) => list.map((c) => (c.id === cid ? { ...c, ...patch } : c)));
  };
  const save = async (cid: string, patch: Partial<Clip>) => {
    const render = clips.find((c) => c.id === cid)?.render;
    local(cid, render?.status === "done" && Object.keys(patch).some((k) => k !== "selected") ? { ...patch, render: { ...render, stale: true } } : patch);
    try { await api(`clips/${cid}`, "PATCH", patch); setError(""); } catch (e) { setError(message(e)); }
    edits.current++;
  };
  const render = async (ids: string[]) => {
    setError("");
    try { await api("render", "POST", { clipIds: ids }); } catch (e) { setError(message(e)); }
    await load();
  };
  const schedule = async (ids: string[]) => {
    try {
      const { settings } = await api<Planner>("planner");
      await api("planner/posts", "POST", { clipIds: ids, platforms: settings.platforms.length ? settings.platforms : ["youtube"] });
      router.push("/planer");
    } catch (e) { setError(message(e)); }
  };
  /** Legt die Position im Style ab. Clips dieses Projekts, die eine eigene hatten, folgen ihr wieder. */
  const moveAll = async (preset: Preset, pos: Point) => {
    if (!book) return;
    const next = { ...book, presets: book.presets.map((p) => (p.id === preset.id ? { ...p, captions: { ...p.captions, pos } } : p)) };
    try {
      await api("presets", "PUT", next);
      setBook(next);
      for (const c of clips) if (c.captionMode !== "off") await save(c.id, { captionMode: null, captionPos: null });
      setTool(null);
    } catch (e) { setError(message(e)); }
  };
  /** Dasselbe für die Bildgröße. */
  const scaleAll = async (preset: Preset, clip: Clip) => {
    if (!book) return;
    const next = { ...book, presets: book.presets.map((p) => (p.id === preset.id ? { ...p, layout: { ...p.layout, view: { ...p.layout.view, ...clip.view } } } : p)) };
    try {
      await api("presets", "PUT", next);
      setBook(next);
      for (const c of clips) if (c.view) await save(c.id, { view: null });
      setTool(null);
    } catch (e) { setError(message(e)); }
  };
  const act = async (path: string) => {
    try { await api(`projects/${id}/${path}`, "POST"); } catch (e) { setError(message(e)); }
    await load();
  };

  if (!project || !book) return <main className="p-6 text-mute">{error ? <Notice tone="error">{error}</Notice> : "Projekt wird geladen"}</main>;

  const clip = clips.find((c) => c.id === current) ?? clips.find((c) => c.status === "ready") ?? null;
  const presetOf = (c: Clip) => book.presets.find((p) => p.id === (c.presetId ?? project.presetId)) ?? book.presets[0];
  const preset = clip ? presetOf(clip) : null;
  const split = !!clip && !!preset && activeLayout(clip, preset) === "split";
  const shown: Part = split ? (part === "game" ? "game" : "face") : "full";
  const withView = (p: Part, view: View) => ({ view: { ...clip?.view, [p]: view } });
  const scale = (p: Part, view: View) => { if (clip) local(clip.id, withView(p, view)); };
  const scaled = (p: Part, view: View) => { if (clip) void save(clip.id, withView(p, view)); };
  const captions = clip && preset ? captionMode(clip, preset, split) : "off";
  const spot = clip && preset ? captionPoint(clip, preset, split) : { x: 0.5, y: 0.73 };
  const ready = clips.filter((c) => c.status === "ready");
  const chosen = ready.filter((c) => c.selected && !rendering(c));
  const finished = clips.filter((c) => c.render?.status === "done");
  const downloadAll = () => fetchAll(finished.map((c) => `/api/clips/${c.id}/video?download=1`));
  const fetchAll = async (links: string[]) => {
    for (const link of links) {
      const a = document.createElement("a");
      a.href = link;
      a.download = "";
      a.click();
      await new Promise((r) => setTimeout(r, 900));
    }
  };

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold">{project.title}</h1>
          <p className="text-sm text-mute">{[project.channel, project.duration ? clock(project.duration) : ""].filter(Boolean).join(", ")}</p>
        </div>
        {ready.length ? (
          <div className="flex flex-wrap gap-2">
            {finished.length ? <Button onClick={() => schedule(finished.map((c) => c.id))}><CalendarPlus size={16} /> {finished.length === 1 ? "Clip einplanen" : `${finished.length} Clips einplanen`}</Button> : null}
            {project.options.mode === "clips" && ready.length > 1 ? <Button onClick={() => fetchAll(ready.map((c) => `/api/clips/${c.id}/original`))}>Originale laden</Button> : null}
            {finished.length > 1 ? <Button onClick={downloadAll}><Download size={16} /> Alle {finished.length} laden</Button> : null}
            <Button tone="main" disabled={!chosen.length || working} onClick={() => render(chosen.map((c) => c.id))}>
              {chosen.length === 1 ? "Ausgewählten Clip rendern" : `Alle ${chosen.length} ausgewählten Clips rendern`}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="mt-4 space-y-3">
        {error ? <Notice tone="error">{error}</Notice> : null}
        {working ? (
          <div className="max-w-xl rounded-xl bg-panel p-5">
            <div className="mb-3 flex items-center justify-between gap-3"><span aria-live="polite">{project.step}</span><span className="text-mute">{Math.round(project.progress * 100)} %</span></div>
            <Bar value={project.progress} label={project.step} />
            <Button tone="quiet" className="mt-2 -ml-2" onClick={() => act("cancel")}>Abbrechen</Button>
          </div>
        ) : null}
        {project.status === "failed" ? (
          <Notice tone="error">{project.error}<div className="mt-3"><Button onClick={() => act("retry")}><RotateCcw size={15} /> Erneut versuchen</Button></div></Notice>
        ) : null}
        {channel && (project.status === "rights" || channel.status !== "green") && !working ? (
          <div className="max-w-2xl"><ChannelCard channel={channel} onChange={load} open waiting={project.status === "rights"} /></div>
        ) : null}
        {channel?.status === "green" && channel.auto?.rules.length && !channel.manual ? <Notice>Clip-Regeln von {channel.name}: {channel.auto.rules.join(", ")}</Notice> : null}
        {project.options.mode === "download" ? <Link href="/downloads" className="inline-flex min-h-10 items-center text-sm text-aqua hover:underline">Zu deinen Downloads</Link> : null}
        {project.note ? <Notice>{project.note}</Notice> : null}
      </div>

      {clips.length ? (
        <div className="mt-5 grid gap-6 md:grid-cols-[minmax(230px,300px)_minmax(0,1fr)] xl:grid-cols-[300px_minmax(320px,1fr)_minmax(360px,440px)]">
          <ul className="flex snap-x gap-2 overflow-x-auto pb-2 md:block md:space-y-1 md:overflow-visible" aria-label="Gefundene Clips">
            {clips.map((c) => (
              <li key={c.id} className={`w-[270px] shrink-0 snap-start rounded-xl md:w-auto ${c.id === clip?.id ? "bg-raised" : "hover:bg-panel"}`}>
                <div className="flex gap-3 p-2.5">
                  <button type="button" disabled={c.status !== "ready"} onClick={() => { setCurrent(c.id); setEditing(null); }} aria-pressed={c.id === clip?.id} className="flex min-w-0 flex-1 gap-3 text-left disabled:cursor-default">
                    <span className={`w-9 shrink-0 text-2xl leading-none font-bold [font-stretch:75%] ${c.score >= 75 ? "text-aqua" : c.score >= 50 ? "text-text" : "text-mute"}`} aria-label={`Viral-Score ${c.score} von 100`}>{c.score}</span>
                    <span className="min-w-0">
                      <span className="line-clamp-2 text-sm leading-snug font-medium">{c.title}</span>
                      <span className="mt-1 block text-xs text-mute">
                        {c.status === "preparing" ? "Wird vorbereitet" : c.status === "failed" ? c.error
                          : rendering(c) ? (c.render!.status === "queued" ? "Wartet auf Render" : `Rendert ${Math.round(c.render!.progress * 100)} %`)
                          : c.render?.status === "done" ? `Fertig gerendert, ${String(c.render.seconds).replace(".", ",")} s`
                          : c.render?.status === "failed" ? "Render fehlgeschlagen" : `ab ${clock(c.startSec)}, ${Math.round(c.endSec - c.startSec)} s`}
                      </span>
                    </span>
                  </button>
                  {c.status === "ready" ? <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={c.selected} aria-label={`„${c.title}“ für den Export auswählen`} onChange={(e) => save(c.id, { selected: e.target.checked })} /> : null}
                </div>
                {c.render?.status === "running" ? <div className="px-2.5 pb-2.5"><Bar value={c.render.progress} label="Render" /></div> : null}
              </li>
            ))}
          </ul>

          {clip && preset ? (
            <>
              <section aria-label="Vorschau" className="min-w-0">
                <div className="mx-auto w-full max-w-[300px] md:max-w-[clamp(220px,31vh,360px)]">
                  <div className="relative">
                    <Preview clip={clip} preset={preset} safeZone={safeZone} playerRef={player} />
                    {tool === "image" ? <ImageMover clip={clip} preset={preset} part={shown} onSelect={setPart} onMove={scale} onCommit={scaled} /> : null}
                    {moving && captions !== "off" ? <CaptionMover at={spot} onMove={(captionPos) => local(clip.id, { captionMode: "free", captionPos })} onCommit={(captionPos) => save(clip.id, { captionMode: "free", captionPos })} /> : null}
                  </div>
                </div>
                <div className="mx-auto mt-3 max-w-sm">
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button tone={tool === "image" ? "main" : "plain"} aria-pressed={tool === "image"} onClick={() => setTool(tool === "image" ? null : "image")}><Scaling size={16} /> {tool === "image" ? "Fertig" : "Bildgröße ändern"}</Button>
                      {captions !== "off" ? <Button tone={moving ? "main" : "plain"} aria-pressed={moving} onClick={() => setTool(moving ? null : "captions")}><Move size={16} /> {moving ? "Fertig" : "Untertitel verschieben"}</Button> : null}
                    </div>
                    {tool === "image" ? <ImageControls clip={clip} preset={preset} part={shown} onSelect={setPart} onMove={scale} onCommit={scaled} onAll={() => scaleAll(preset, clip)} /> : null}
                    {moving && captions !== "off" ? (
                      <div className="mt-3 rounded-xl bg-panel p-3.5">
                        <p className="mb-3 text-sm text-mute">Zieh den Rahmen im Bild dorthin, wo die Untertitel stehen sollen.</p>
                        <div onPointerUp={() => save(clip.id, { captionMode: "free", captionPos: spot })} onKeyUp={() => save(clip.id, { captionMode: "free", captionPos: spot })}><Slider label="Höhe im Bild" value={(1 - spot.y) * 100} min={6} max={94} step={1} unit=" %" onChange={(v) => local(clip.id, { captionMode: "free", captionPos: inFrame({ x: spot.x, y: 1 - v / 100 }) })} /></div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button onClick={() => moveAll(preset, spot)}>Für alle Clips übernehmen</Button>
                          {clip.captionMode || clip.captionPos ? <Button tone="quiet" onClick={() => save(clip.id, { captionMode: null, captionPos: null })}>Zurücksetzen</Button> : null}
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-mute">„Für alle Clips“ gilt auch für neue Clips mit dem Style „{preset.name}“.</p>
                      </div>
                    ) : null}
                </div>
                <div className="mt-2 flex justify-center"><Toggle label="Verdeckte Bereiche von TikTok und Shorts zeigen" checked={safeZone} onChange={setSafeZone} /></div>
                <div className="mt-3">
                  <TrimTimeline clip={clip} preset={preset} playerRef={player}
                    onChange={(startSec, endSec) => local(clip.id, { startSec, endSec })}
                    onCommit={() => save(clip.id, { startSec: clip.startSec, endSec: clip.endSec })} />
                </div>
              </section>

              <section className="min-w-0 md:col-start-2 xl:col-start-3" aria-label="Clip bearbeiten">
                <p className="text-sm leading-relaxed text-mute">{clip.reason}</p>
                <div role="tablist" className="mt-4 flex gap-5 border-b border-line">
                  {TABS.map((t) => (
                    <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={`-mb-px border-b-2 py-2.5 text-sm font-semibold ${tab === t ? "border-aqua" : "border-transparent text-mute hover:text-text"}`}>{t}</button>
                  ))}
                </div>
                <div className="space-y-5 py-5" role="tabpanel">
                  {tab === "Text" ? (
                    <>
                      <Field label="Hook-Banner">
                        <Input value={clip.suggestedHook} maxLength={120} onChange={(e) => local(clip.id, { suggestedHook: e.target.value })} onBlur={() => save(clip.id, { suggestedHook: clip.suggestedHook })} />
                      </Field>
                      <div>
                        <p className="mb-2 text-sm text-mute">Untertitel: Wort antippen, um es zu korrigieren. Leere Wörter verschwinden.</p>
                        <div className="flex flex-wrap gap-x-0.5 gap-y-1 leading-relaxed">
                          {clip.words.map((w, i) => {
                            if (w.end < clip.startSec || w.start > clip.endSec) return null;
                            const done = () => { setEditing(null); void save(clip.id, { words: clip.words }); };
                            return editing === i ? (
                              <input key={i} autoFocus value={w.word} size={Math.max(3, w.word.length)} maxLength={80} aria-label="Wort korrigieren" className="rounded bg-deep px-1.5 py-0.5 ring-1 ring-aqua"
                                onChange={(e) => local(clip.id, { words: clip.words.map((x, k) => (k === i ? { ...x, word: e.target.value } : x)) })}
                                onBlur={done} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
                            ) : (
                              <button key={i} type="button" className="min-w-6 rounded px-1.5 py-0.5 hover:bg-raised" onClick={() => setEditing(i)}>{w.word.trim() || <span className="text-mute" aria-label="Leeres Wort">–</span>}</button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  ) : null}

                  {tab === "Style" ? (
                    <>
                      <Field label="Style für diesen Clip">
                        <Select value={preset.id} onChange={(e) => save(clip.id, { presetId: e.target.value })}>{book.presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
                      </Field>
                      <div className="flex flex-wrap gap-2">
                        <Button onClick={async () => { try { await api(`projects/${id}`, "PATCH", { presetId: preset.id }); } catch (e) { setError(message(e)); } await load(); }}>Für alle Clips übernehmen</Button>
                        <Link href={`/style?preset=${preset.id}&clip=${clip.id}&project=${id}`} className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-mute hover:text-text">Style bearbeiten</Link>
                      </div>
                      <Toggle label="Sprechpausen herausschneiden" checked={cutsPauses(clip, preset)} onChange={(cutPauses) => save(clip.id, { cutPauses })} />
                      <Toggle label="Abspann mit Logo und Abo-Aufruf" checked={hasOutro(clip, preset)} onChange={(outro) => save(clip.id, { outro })} />
                      <Field label="Untertitel für diesen Clip" hint="„Aus“ passt, wenn der Streamer schon eigene Untertitel im Bild hat.">
                        <Select value={captions} onChange={(e) => save(clip.id, { captionMode: e.target.value as Clip["captionMode"], ...(e.target.value === "free" ? { captionPos: spot } : {}) })}>
                          <option value="bottom">Unten im Bild</option>{split ? <option value="seam">Zwischen Facecam und Gameplay</option> : null}<option value="free">Von Hand verschoben</option><option value="off">Aus</option>
                        </Select>
                      </Field>
                      <Field label="Layout für diesen Clip">
                        <Select value={clip.layout ?? ""} onChange={(e) => save(clip.id, { layout: (e.target.value || null) as Clip["layout"] })}>
                          <option value="">Wie im Style</option><option value="split">Split-Screen</option><option value="crop">Ganzes Bild mit Face-Tracking</option>
                        </Select>
                      </Field>
                      {(clip.layout ?? preset.layout.mode) === "split" ? (
                        <>
                          {activeLayout(clip, preset) === "crop" ? <Notice>In diesem Clip wurde keine Facecam gefunden, deshalb läuft er im Vollbild. Verschiebe den Facecam-Rahmen, um den Split-Screen einzuschalten.</Notice> : null}
                          <RegionEditor clip={clip} preset={preset} onChange={(patch) => save(clip.id, patch)} />
                        </>
                      ) : null}
                    </>
                  ) : null}

                  {tab === "Veröffentlichen" ? (
                    <>
                      <Result clip={clip} seconds={totalFrames(clip, preset, preset.export.fps) / preset.export.fps} onRender={() => render([clip.id])} />
                      {project.options.mode === "clips" ? <a href={`/api/clips/${clip.id}/original`} download className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-mute hover:text-text"><Download size={16} /> Original im Querformat laden</a> : null}
                      <Block title="Titel"><>{clip.hookTitles.map((t) => <CopyText key={t} label="Titel" text={t} />)}</></Block>
                      <Block title="TikTok"><CopyText label="TikTok-Text" text={[clip.tiktokCaption, channel?.credit, clip.hashtags.join(" ")].filter(Boolean).join("\n")} /></Block>
                      <Block title="YouTube Shorts"><><CopyText label="Shorts-Titel" text={clip.shortsTitle} /><CopyText label="Shorts-Beschreibung" text={[clip.shortsDescription, channel?.credit && `${channel.credit}: ${channel.url}`, clip.hashtags.join(" ")].filter(Boolean).join("\n")} /></></Block>
                    </>
                  ) : null}
                </div>
              </section>
            </>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}

const Block = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div><h3 className="mb-2 text-sm font-semibold">{title}</h3><div className="space-y-2">{children}</div></div>
);

function Result({ clip, seconds, onRender }: { clip: Clip; seconds: number; onRender: () => void }) {
  const r = clip.render;
  const link = "inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold";
  if (r && rendering(clip)) return <div><p className="mb-2 text-sm">{r.status === "queued" ? "Wartet auf den vorherigen Render" : `Wird gerendert, ${Math.round(r.progress * 100)} %`}</p><Bar value={r.progress} label="Render" /></div>;
  return (
    <div className="space-y-3">
      {r?.status === "failed" ? <Notice tone="error">{r.error}</Notice> : null}
      {r?.status === "done" ? (
        <>
          {Math.abs(seconds - (r.seconds ?? 0)) > 0.3 ? <Notice tone="error">Diese Datei ist noch die alte Fassung mit {String(r.seconds).replace(".", ",")} s. Mit den aktuellen Einstellungen wird der Clip {seconds.toFixed(1).replace(".", ",")} s lang. Rendere ihn neu.</Notice>
            : r.stale ? <Notice tone="error">Du hast den Clip nach dem Rendern geändert. Die Änderung ist erst nach einem neuen Render im Video.</Notice> : null}
          <p className="text-sm text-mute">Full HD (1080p), 1080 × 1920, {String(r.seconds).replace(".", ",")} s, {(r.size! / 1e6).toFixed(1).replace(".", ",")} MB, {r.lufs!.toFixed(1).replace(".", ",")} LUFS</p>
          <div className="flex flex-wrap gap-2">
            <a className={`${link} bg-aqua text-deep hover:bg-[#86ebde]`} href={`/api/clips/${clip.id}/video?download=1`} download><Download size={16} /> Video laden</a>
            <a className={`${link} bg-raised hover:bg-line`} href={`/api/clips/${clip.id}/thumbnail`} download>Thumbnail laden</a>
          </div>
        </>
      ) : null}
      <Button tone={r?.status === "done" ? "quiet" : "main"} onClick={onRender}>{r?.status === "done" ? "Mit Änderungen neu rendern" : "Diesen Clip rendern"}</Button>
    </div>
  );
}
