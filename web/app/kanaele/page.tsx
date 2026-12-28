"use client";
import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ChannelCard } from "../../components/ChannelCard";
import { Button, Field, Input, Notice, Select } from "../../components/ui";
import { api, message } from "../../lib/api";
import type { Channel, Discovery, Health } from "../../lib/types";

export default function Channels() {
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [search, setSearch] = useState<Discovery | null>(null);
  const [auto, setAuto] = useState(false);
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("");
  const [language, setLanguage] = useState("de");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [list, last] = await Promise.all([api<Channel[]>("channels"), api<Discovery | null>("discover")]);
      setChannels(list);
      setSearch(last);
    } catch (e) { setError(message(e)); }
  }, []);
  useEffect(() => { void load(); api<Health>("health").then((h) => setAuto(h.claude)).catch(() => undefined); }, [load]);
  const polling = search?.running || channels?.some((c) => c.checking || c.watch.on);
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [polling, load]);

  const run = async (job: () => Promise<unknown>) => {
    setError("");
    setBusy(true);
    try { await job(); } catch (e) { setError(message(e)); }
    setBusy(false);
    await load();
  };
  const check = (q: string, hint?: string) => run(async () => { await api("channels", "POST", { query: q, hint }); setQuery(""); });

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-bold">Wen darfst du clippen?</h1>
      <p className="mt-3 max-w-prose leading-relaxed text-mute">{auto ? "Vor jedem Link sucht die App nach offiziellen Clip-Regeln. Grün gibt es nur mit Beleg oder wenn du die Erlaubnis selbst einträgst." : "Jeden Kanal gibst du einmal frei: als eigenen Kanal oder mit einer Notiz, wo die Erlaubnis steht."} Spiele, Musik und Gäste können eigene Rechte haben. Das ist keine Rechtsberatung.</p>
      {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}

      <section className="mt-9">
        <h2 className="text-xl font-semibold">Streamer mit Clipper-Programm finden</h2>
        <form className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_170px_auto]" onSubmit={(e) => { e.preventDefault(); if (auto) void run(() => api("discover", "POST", { topic, language })); else window.open(`https://www.google.com/search?q=${encodeURIComponent(`${topic} ${{ de: "deutsche Streamer", en: "streamer", tr: "Türkçe yayıncı", es: "streamer español", fr: "streamer français" }[language] ?? "streamer"} clipper program clips TikTok`.trim())}`, "_blank", "noopener"); }}>
          <Field label="Thema oder Spiel"><Input value={topic} maxLength={100} placeholder="z. B. Minecraft, leer für alles" onChange={(e) => setTopic(e.target.value)} /></Field>
          <Field label="Sprache"><Select value={language} onChange={(e) => setLanguage(e.target.value)}><option value="de">Deutsch</option><option value="en">Englisch</option><option value="tr">Türkisch</option><option value="es">Spanisch</option><option value="fr">Französisch</option><option value="">Alle</option></Select></Field>
          <Button tone="main" type="submit" disabled={busy || search?.running}>{!auto ? "Bei Google suchen" : search?.running ? "Sucht im Web" : "Programme suchen"}</Button>
        </form>
        <p className="mt-2 text-xs text-mute">{auto ? "Jede Suche nutzt deinen Claude-API-Key und kostet etwas." : "Öffnet die Suche in einem neuen Tab. Gib gefundene Kanäle unten ein."}</p>
        {search?.error ? <div className="mt-3"><Notice tone="error">{search.error}</Notice></div> : null}
        {search && !search.running && !search.error ? (
          search.programs.length ? (
            <ul className="mt-4 divide-y divide-line">
              {search.programs.map((p) => (
                <li key={p.id} className="py-4">
                  <h3 className="font-semibold">{p.name} <span className="font-normal text-mute">{p.official ? "offizielle Seite" : "Quelle ist nicht offiziell"}</span></h3>
                  <p className="mt-1 text-sm leading-relaxed text-mute">{p.summary}</p>
                  {p.pay ? <p className="mt-1 text-sm">Vergütung: {p.pay}</p> : null}
                  {p.rules.length ? <p className="mt-1 text-sm">Regeln: {p.rules.join(", ")}</p> : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <a href={p.programUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-raised px-4 text-sm font-semibold hover:bg-line">Programm ansehen <ExternalLink size={14} /></a>
                    {p.channelUrl ? <Button tone="quiet" disabled={busy} onClick={() => check(p.channelUrl, p.programUrl)}>Kanal prüfen</Button> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="mt-4 text-mute">Keine belegten Programme gefunden. Versuche ein anderes Thema oder eine andere Sprache.</p>
        ) : null}
      </section>

      <section className="mt-12">
        <h2 className="text-xl font-semibold">Deine Kanäle</h2>
        <form className="mt-3 flex flex-col gap-3 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (query.trim()) void check(query.trim()); }}>
          <Input aria-label="Kanal" className="sm:flex-1" value={query} placeholder="Twitch-Name, @YouTube-Name oder Link" onChange={(e) => setQuery(e.target.value)} />
          <Button type="submit" disabled={busy || !query.trim()}>{auto ? "Kanal prüfen" : "Kanal hinzufügen"}</Button>
        </form>
        {channels?.length === 0 ? <p className="mt-4 text-mute">Noch keine Kanäle. Sie erscheinen hier, sobald du einen Link analysierst oder einen Kanal prüfst.</p> : null}
        <div className="mt-4 space-y-3">{channels?.map((c) => <ChannelCard key={c.id} channel={c} onChange={load} />)}</div>
      </section>
    </main>
  );
}
