"use client";
import { ExternalLink, Plus, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { HandleField } from "../../components/HandleField";
import { OfferList } from "../../components/PlanOffer";
import { Button, CopyText, Field, Input, Notice, Select, Toggle } from "../../components/ui";
import { api, message } from "../../lib/api";
import type { Planner, PlannerSettings, Platform, Post } from "../../lib/types";

const NAMES: Record<Platform, string> = { youtube: "YouTube", tiktok: "TikTok" };
const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const STATUS: Record<Post["status"], [string, string]> = {
  draft: ["Entwurf", "#FFD28A"], planned: ["Freigegeben", "#5CE1D0"], uploading: ["Lädt hoch", "#5CE1D0"],
  scheduled: ["Auf YouTube, geht automatisch online", "#5CE1D0"], inbox: ["Im TikTok-Postfach, jetzt dort posten", "#FFD28A"],
  done: ["Veröffentlicht", "#A3C4C8"], failed: ["Fehlgeschlagen", "#FF8A70"],
};
const pad = (n: number) => String(n).padStart(2, "0");
const local = (at: number) => { const d = new Date(at * 1000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const day = (at: number) => new Date(at * 1000).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
const time = (at: number) => new Date(at * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

export default function PlannerPage() {
  const [data, setData] = useState<Planner | null>(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const edits = useRef(0);

  const load = useCallback(async () => {
    const before = edits.current;
    try {
      const next = await api<Planner>("planner");
      if (edits.current === before) setData(next);
    } catch (e) { setError(message(e)); }
  }, []);
  useEffect(() => {
    const problem = new URLSearchParams(location.search).get("fehler");
    if (problem) { setError(problem); history.replaceState(null, "", "/planer"); }
    void load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  if (!data) return <main className="p-6 text-mute">{error ? <Notice tone="error">{error}</Notice> : "Planer wird geladen"}</main>;
  const { accounts, settings, posts } = data;

  const run = async (job: () => Promise<unknown>) => {
    edits.current++;
    setError("");
    try { await job(); } catch (e) { setError(message(e)); }
    edits.current++;
    await load();
  };
  const save = (patch: Partial<PlannerSettings>) => {
    const next = { ...settings, ...patch };
    setData({ ...data, settings: next });
    return run(() => api("planner", "PUT", next));
  };
  const local_ = (id: string, patch: Partial<Post>) => { edits.current++; setData({ ...data, posts: posts.map((p) => (p.id === id ? { ...p, ...patch } : p)) }); };
  const connect = (p: Platform) => run(async () => { location.href = (await api<{ url: string }>(`accounts/${p}/connect`, "POST", { back: `${location.origin}/planer` })).url; });

  const drafts = posts.filter((p) => p.status === "draft");
  const usable = drafts.filter((p) => accounts[p.platform].connected);
  const open = posts.filter((p) => p.status !== "done");
  const done = posts.filter((p) => p.status === "done").reverse();
  const groups = open.reduce<[string, Post[]][]>((list, p) => {
    const d = day(p.publishAt);
    if (list.at(-1)?.[0] === d) list.at(-1)![1].push(p); else list.push([d, [p]]);
    return list;
  }, []);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Planer</h1>
        {usable.length ? (confirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">{usable.length === 1 ? "1 Clip wird" : `${usable.length} Clips werden`} hochgeladen. Sicher?</span>
            <Button tone="main" onClick={() => { setConfirming(false); void run(() => api("planner/release", "POST", { ids: usable.map((p) => p.id) })); }}>Ja, freigeben</Button>
            <Button tone="quiet" onClick={() => setConfirming(false)}>Abbrechen</Button>
          </div>
        ) : <Button tone="main" onClick={() => setConfirming(true)}>{usable.length === 1 ? "Entwurf freigeben" : `${usable.length} Entwürfe freigeben`}</Button>) : null}
      </div>
      {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-10 md:grid-cols-[minmax(0,1fr)_300px]">
        <section>
          <OfferList onPlanned={load} />
          {open.length === 0 ? <p className="text-mute">Nichts geplant. Rendere Clips in einem <Link href="/" className="text-aqua hover:underline">Projekt</Link> und wähle dort „Clips einplanen“.</p> : null}
          {groups.map(([label, list]) => (
            <div key={label} className="mb-7">
              <h2 className="mb-2 font-semibold">{label}</h2>
              <ul className="space-y-2">{list.map((p) => <Item key={p.id} post={p} connected={accounts[p.platform].connected} change={(patch) => local_(p.id, patch)} run={run} />)}</ul>
            </div>
          ))}
          {done.length ? (
            <details><summary className="py-2 text-mute hover:text-text">Veröffentlicht ({done.length})</summary>
              <ul className="mt-2 divide-y divide-line">{done.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0"><span className="block truncate">{p.title || p.clipTitle}</span><span className="text-mute">{NAMES[p.platform]}, {day(p.publishAt)}</span></span>
                  {p.platform === "youtube" && p.remoteId ? <a href={`https://www.youtube.com/shorts/${p.remoteId}`} target="_blank" rel="noreferrer" className="flex min-h-9 shrink-0 items-center gap-1.5 text-aqua hover:underline">Ansehen <ExternalLink size={14} /></a> : null}
                </li>))}
              </ul>
            </details>
          ) : null}
        </section>

        <aside className="space-y-8">
          <div>
            <h2 className="mb-3 font-semibold">Konten</h2>
            <ul className="space-y-3">
              {(["youtube", "tiktok"] as const).map((p) => (
                <li key={p} className="rounded-xl bg-panel p-3.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span><span className="block font-semibold">{NAMES[p]}</span><span className="text-mute">{accounts[p].connected ? accounts[p].name : accounts[p].configured ? "Nicht verbunden" : "Zugang fehlt in .env"}</span></span>
                    {accounts[p].connected
                      ? <Button tone="quiet" onClick={() => run(() => api(`accounts/${p}`, "DELETE"))}>Trennen</Button>
                      : <Button disabled={!accounts[p].configured} onClick={() => connect(p)}>Verbinden</Button>}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-mute">{p === "youtube" ? "Wird sofort privat hochgeladen und geht zum Termin von selbst online." : "Landet zum Termin als Entwurf im TikTok-Postfach. Du tippst dort auf Posten."}{accounts[p].configured ? "" : " Die Einrichtung steht im README."}</p>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="mb-3 font-semibold">Zeiten</h2>
            <div className="flex gap-1" role="group" aria-label="Wochentage">
              {DAYS.map((d, i) => {
                const on = settings.weekdays.includes(i);
                return <button key={d} type="button" aria-pressed={on} disabled={on && settings.weekdays.length === 1} onClick={() => save({ weekdays: on ? settings.weekdays.filter((x) => x !== i) : [...settings.weekdays, i].sort() })} className={`h-10 flex-1 rounded-lg text-sm font-semibold ${on ? "bg-aqua text-deep" : "bg-panel text-mute"}`}>{d}</button>;
              })}
            </div>
            <ul className="mt-3 space-y-2">
              {settings.times.map((t, i) => (
                <li key={i} className="flex gap-2">
                  <Input type="time" aria-label={`Uhrzeit ${i + 1}`} value={t} onChange={(e) => e.target.value && save({ times: settings.times.map((x, k) => (k === i ? e.target.value : x)) })} />
                  {settings.times.length > 1 ? <button type="button" aria-label={`${t} Uhr entfernen`} className="grid size-10 shrink-0 place-items-center rounded-lg text-mute hover:text-text" onClick={() => save({ times: settings.times.filter((_, k) => k !== i) })}><X size={16} /></button> : null}
                </li>
              ))}
            </ul>
            {settings.times.length < 6 ? <Button tone="quiet" className="mt-1 -ml-2" onClick={() => save({ times: [...settings.times, "20:00"] })}><Plus size={15} /> Uhrzeit</Button> : null}
          </div>
          <div className="space-y-3">
            <h2 className="font-semibold">Einplanen für</h2>
            {(["youtube", "tiktok"] as const).map((p) => <Toggle key={p} label={NAMES[p]} checked={settings.platforms.includes(p)} onChange={(on) => save({ platforms: on ? [...settings.platforms, p] : settings.platforms.filter((x) => x !== p) })} />)}
            <Field label="YouTube-Kategorie"><Select value={settings.category} onChange={(e) => save({ category: e.target.value })}><option value="20">Gaming</option><option value="24">Unterhaltung</option><option value="23">Comedy</option><option value="22">Menschen und Blogs</option></Select></Field>
            <Toggle label="Original-Kanal auch im Titel verlinken" checked={settings.linkInTitle} onChange={(linkInTitle) => save({ linkInTitle })} />
            <p className="text-xs leading-relaxed text-mute">In der Beschreibung steht er immer.</p>
            <Toggle label="Videos sind speziell für Kinder" checked={settings.madeForKids} onChange={(madeForKids) => save({ madeForKids })} />
          </div>
          <div className="rounded-xl bg-panel p-3.5">
            <Toggle label="Autopilot" checked={settings.autopilot} onChange={(autopilot) => save({ autopilot })} />
            <p className="mt-1 text-xs leading-relaxed text-mute">Jeder fertig gerenderte Clip wird ohne Rückfrage auf den nächsten freien Termin gelegt und auf YouTube veröffentlicht. Bei TikTok bleibt es beim Entwurf. Fehlt der YouTube-Name des Original-Kanals, bleibt der Clip ein Entwurf. Gilt nur für freigegebene Kanäle.</p>
          </div>
        </aside>
      </div>
    </main>
  );
}

function Item({ post: p, connected, change, run }: { post: Post; connected: boolean; change: (patch: Partial<Post>) => void; run: (job: () => Promise<unknown>) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const save = (patch: Partial<Post>) => run(() => api(`planner/posts/${p.id}`, "PATCH", patch));
  const release = () => run(() => api("planner/release", "POST", { ids: [p.id] }));
  const [label, color] = STATUS[p.status];
  const youtube = p.platform === "youtube";
  return (
    <li className="rounded-xl bg-panel p-3.5">
      <div className="flex gap-3.5">
        <span className="w-12 shrink-0 text-lg leading-6 font-semibold">{time(p.publishAt)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{p.title || p.clipTitle}</p>
          <p className="mt-0.5 text-sm text-mute">{NAMES[p.platform]}: <span style={{ color }}>{label}</span></p>
          {p.creator && ["draft", "planned", "failed"].includes(p.status) ? <HandleField channelId={p.creator.channelId} name={p.creator.name} platform={p.platform} handle={p.creator.handle} searching={p.creator.searching} onChange={() => run(async () => {})} /> : null}
          {p.error || p.note ? <p className={`mt-1 text-sm ${p.error ? "text-coral" : "text-mute"}`}>{p.error ?? p.note}</p> : null}
          <div className="mt-1 -ml-2 flex flex-wrap">
            {p.status === "draft" ? <Button tone="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Schließen" : "Bearbeiten"}</Button> : null}
            {!youtube && ["planned", "inbox"].includes(p.status) ? <Button tone="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>Text anzeigen</Button> : null}
            {p.status === "draft" && connected ? <Button tone="quiet" onClick={release}>Freigeben</Button> : null}
            {p.status === "failed" ? <Button tone="quiet" onClick={release}>Erneut versuchen</Button> : null}
            {youtube && p.remoteId ? <a href={`https://studio.youtube.com/video/${p.remoteId}/edit`} target="_blank" rel="noreferrer" className="flex min-h-10 items-center gap-1.5 px-2 text-sm font-semibold text-mute hover:text-text">In YouTube Studio ändern <ExternalLink size={14} /></a> : null}
            {["draft", "planned", "failed"].includes(p.status) ? <Button tone="quiet" onClick={() => run(() => api(`planner/posts/${p.id}`, "DELETE"))}>Entfernen</Button> : null}
          </div>
        </div>
      </div>
      {open && p.status === "draft" ? (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <Field label="Termin"><Input type="datetime-local" value={local(p.publishAt)} onChange={(e) => { const at = new Date(e.target.value).getTime() / 1000; if (at) void save({ publishAt: at }); }} /></Field>
          {youtube ? <Field label="Titel"><Input value={p.title} maxLength={100} onChange={(e) => change({ title: e.target.value })} onBlur={() => save({ title: p.title })} /></Field> : null}
          <Field label={youtube ? "Beschreibung" : "Text zum Einfügen in TikTok"}><textarea rows={5} value={p.description} maxLength={youtube ? 4900 : 2200} onChange={(e) => change({ description: e.target.value })} onBlur={() => save({ description: p.description })} className="w-full rounded-lg border border-line bg-deep px-3 py-2 text-sm leading-relaxed" /></Field>
        </div>
      ) : null}
      {open && !youtube && p.status !== "draft" ? <div className="mt-3"><CopyText label="TikTok-Text" text={p.description} /></div> : null}
    </li>
  );
}
