"use client";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChannelCard } from "../../components/ChannelCard";
import { Bar, Button, Field, Input, Notice, Select, Toggle } from "../../components/ui";
import { api, message } from "../../lib/api";
import type { Channel, TrendClip, Trends, TrendSettings } from "../../lib/types";

const SIZE = { small: "kleiner Kanal", medium: "mittlerer Kanal", large: "großer Kanal" } as const;
const ago = (at: number) => {
  const h = Math.max(1, Math.round((Date.now() / 1000 - at) / 3600));
  return h < 36 ? `vor ${h} Std.` : `vor ${Math.round(h / 24)} Tagen`;
};

export default function TopClips() {
  const [data, setData] = useState<Trends | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [open, setOpen] = useState<Channel | null>(null);
  const [openClip, setOpenClip] = useState("");

  const load = useCallback(() => api<Trends>("trends").then(setData).catch((e) => setError(message(e))), []);
  useEffect(() => { void load(); }, [load]);
  const running = data?.running;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(load, 1500);
    return () => clearInterval(timer);
  }, [running, load]);

  if (!data) return <main className="p-6 text-mute">{error ? <Notice tone="error">{error}</Notice> : "Top-Clips werden geladen"}</main>;
  const { settings, clips } = data;
  const run = async (job: () => Promise<unknown>) => {
    setError("");
    setInfo("");
    try { await job(); } catch (e) { setError(message(e)); }
    await load();
  };
  const change = (patch: Partial<TrendSettings>) => {
    const next = { ...settings, ...patch };
    setData({ ...data, settings: next });
    return run(() => api("trends/settings", "PUT", next));
  };
  const fetchClips = (ids: string[]) => run(async () => {
    await api("trends/load", "POST", { ids });
    setInfo(ids.length === 1 ? "Der Clip wird geladen." : `${ids.length} Clips werden geladen.`);
  });
  const show = (c: TrendClip) => run(async () => {
    if (openClip === c.id) return setOpenClip("");
    setOpen(await api<Channel>("channels/open", "POST", { query: `https://www.twitch.tv/${c.login}` }));
    setOpenClip(c.id);
  });
  const free = clips.filter((c) => c.rights === "green" && !c.loaded);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-bold">Die besten Clips aus ganz Deutschland</h1>
      <p className="mt-2 max-w-prose leading-relaxed text-mute">Durchsucht deutschsprachige Twitch-Kanäle jeder Größe, auch die kleinen.</p>

      {!data.ready ? <Access onDone={load} /> : (
        <>
          <div className="mt-6 grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_110px_auto]">
            <Field label="Zeitraum"><Select value={settings.hours} onChange={(e) => change({ hours: Number(e.target.value) })}><option value={24}>Letzte 24 Stunden</option><option value={48}>Letzte 2 Tage</option><option value={72}>Letzte 3 Tage</option><option value={168}>Letzte Woche</option></Select></Field>
            <Field label="Kanäle"><Select value={settings.size} onChange={(e) => change({ size: e.target.value as TrendSettings["size"] })}><option value="mix">Alle Größen gemischt</option><option value="small">Nur kleine (unter 100 Zuschauer)</option><option value="medium">Nur mittlere (100 bis 999)</option><option value="large">Nur große (ab 1.000)</option></Select></Field>
            <Field label="Anzahl"><Select value={settings.count} onChange={(e) => change({ count: Number(e.target.value) })}>{[10, 30, 50, 100].map((n) => <option key={n}>{n}</option>)}</Select></Field>
            <Button tone="main" disabled={running} onClick={() => run(() => api("trends", "POST"))}>{running ? "Sucht" : "Beste Clips suchen"}</Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-7">
            <Toggle label="Jeden Tag automatisch suchen" checked={settings.auto} onChange={(auto) => change({ auto })} />
            {settings.auto ? <Toggle label="Clips freigegebener Kanäle gleich laden" checked={settings.autoLoad} onChange={(autoLoad) => change({ autoLoad })} /> : null}
          </div>
        </>
      )}

      <div className="mt-5 space-y-3">
        {error || data.error ? <Notice tone="error">{error || data.error}</Notice> : null}
        {info ? <Notice>{info} Du findest sie unter <Link href="/" className="text-aqua underline">Projekte</Link>.</Notice> : null}
        {running ? <div className="max-w-xl rounded-xl bg-panel p-5"><p className="mb-3" aria-live="polite">{data.step}</p><Bar value={data.progress} label={data.step} /></div> : null}
      </div>

      {clips.length ? (
        <section className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-mute">{clips.length} Clips aus {data.checked ?? 0} durchsuchten Kanälen, {data.at ? `Stand ${new Date(data.at * 1000).toLocaleString("de-DE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} Uhr` : ""}</p>
            {free.length ? <Button onClick={() => fetchClips(free.map((c) => c.id))}>{free.length === 1 ? "1 freigegebenen Clip laden" : `Alle ${free.length} freigegebenen laden`}</Button> : null}
          </div>
          <ul className="mt-3 divide-y divide-line">
            {clips.map((c) => (
              <li key={c.id} className="py-4">
                <div className="flex gap-4">
                  <a href={c.url} target="_blank" rel="noreferrer" className="w-32 shrink-0 sm:w-48" aria-label={`${c.title} auf Twitch ansehen`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={c.thumbnail} alt="" loading="lazy" className="aspect-video w-full rounded-lg bg-raised object-cover" />
                  </a>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{c.title}</p>
                    <p className="mt-1 text-sm text-mute">{c.name}, {SIZE[c.size]}</p>
                    <p className="text-sm text-mute">{c.views.toLocaleString("de-DE")} Aufrufe, {Math.round(c.duration)} s, {ago(c.at)}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {c.loaded ? <span className="text-sm text-aqua">Schon geladen</span>
                        : c.rights === "green" ? <Button onClick={() => fetchClips([c.id])}>Laden</Button>
                        : <Button aria-expanded={openClip === c.id} onClick={() => show(c)}>{c.rights === "red" ? "Kanal gesperrt" : "Rechte klären"}</Button>}
                      <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 px-2 text-sm font-semibold text-mute hover:text-text">Ansehen <ExternalLink size={14} /></a>
                    </div>
                  </div>
                </div>
                {open && openClip === c.id && !c.loaded && c.rights !== "green" ? (
                  <div className="mt-3"><ChannelCard channel={open} open onChange={async () => { setOpen(await api<Channel>("channels/open", "POST", { query: open.url }).catch(() => open)); await load(); }} /></div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}

function Access({ onDone }: { onDone: () => void }) {
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    setError("");
    try { await api("twitch-access", "POST", { clientId: id.trim(), clientSecret: secret.trim() }); onDone(); } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  return (
    <section className="mt-6 max-w-2xl rounded-xl bg-panel p-5">
      <h2 className="text-lg font-semibold">Einmal mit Twitch verbinden</h2>
      <p className="mt-1 text-sm leading-relaxed text-mute">Für die Suche über alle Kanäle verlangt Twitch einen eigenen Zugang.</p>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed">
        <li>Öffne <a className="text-aqua underline" href="https://dev.twitch.tv/console/apps/create" target="_blank" rel="noreferrer">dev.twitch.tv</a> und melde dich mit deinem Twitch-Konto an. Die Zwei-Faktor-Anmeldung muss dort eingeschaltet sein.</li>
        <li>Name: etwas Eigenes, zum Beispiel „Mein Clip Studio 123“. OAuth-Umleitungs-URL: <code>http://localhost:3000</code>. Kategorie: „Application Integration“. Client-Typ, falls gefragt: „Vertraulich“.</li>
        <li>Klicke auf „Erstellen“, dann bei deiner Anwendung auf „Verwalten“.</li>
        <li>Kopiere die Client-ID hierher. Klicke auf „Neues Geheimnis“ und kopiere es ebenfalls.</li>
      </ol>
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="Client-ID"><Input value={id} autoComplete="off" onChange={(e) => setId(e.target.value)} /></Field>
        <Field label="Client-Geheimnis"><Input type="password" value={secret} autoComplete="off" onChange={(e) => setSecret(e.target.value)} /></Field>
        <Button tone="main" type="submit" className="sm:col-span-2 sm:justify-self-start" disabled={busy || !id.trim() || !secret.trim()}>{busy ? "Wird geprüft" : "Verbinden"}</Button>
      </form>
      {error ? <div className="mt-3"><Notice tone="error">{error}</Notice></div> : null}
      <p className="mt-3 text-xs text-mute">Die Daten bleiben auf deinem Computer.</p>
    </section>
  );
}
