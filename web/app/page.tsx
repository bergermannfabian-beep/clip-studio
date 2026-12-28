"use client";
import { Download, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { TwitchClips } from "../components/TwitchClips";
import { Bar, Button, Field, Input, Notice, Select } from "../components/ui";
import { api, clock, message, parseClock, upload } from "../lib/api";
import { VERSION } from "../lib/version";
import type { Health, Project, Vod } from "../lib/types";

const isVideoLink = (t: string) => /youtu\.?be/i.test(t) || /twitch\.tv\/(videos\/|\w+\/(clip|v)\/)|clips\.twitch\.tv/i.test(t);

export default function Home() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [count, setCount] = useState("8");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [language, setLanguage] = useState("");
  const [whisper, setWhisper] = useState("");
  const [vods, setVods] = useState<Vod[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [health, setHealth] = useState<Health | null>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);

  const load = useCallback(() => api<Project[]>("projects").then((list) => setProjects(list.filter((p) => p.options.mode !== "download"))).catch((e) => setError(message(e))), []);
  useEffect(() => {
    api<Health>("health").then(setHealth).catch((e) => setError(message(e)));
    void load();
  }, [load]);
  const active = projects?.some((p) => p.status === "running" || p.status === "queued");
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [active, load]);

  const options = () => {
    const a = parseClock(from);
    const b = parseClock(to);
    if (Number.isNaN(a) || Number.isNaN(b)) throw new Error("Schreibe Zeiten so: 45, 12:30 oder 1:05:00.");
    if (a !== null && b !== null && b <= a) throw new Error("Das Ende muss nach dem Anfang liegen.");
    return { count: Number(count), from: a, to: b, language: language || null, whisper: whisper || null };
  };

  const work = async (label: string, job: () => Promise<void>) => {
    setError("");
    setBusy(label);
    try { await job(); } catch (e) { setError(message(e)); }
    setBusy("");
  };
  const analyze = (url: string) =>
    work("Analyse startet", async () => {
      const project = await api<Project>("analyze", "POST", { url, ...options() });
      router.push(`/project/${project.id}`);
    });
  const save = (url: string) =>
    work("Download startet", async () => {
      await api("download", "POST", { urls: [url] });
      router.push("/downloads");
    });
  const submit = () => {
    const value = text.trim();
    if (!value) return setError("Füge einen Link ein oder gib einen Twitch-Kanal ein.");
    if (isVideoLink(value) || (/^https?:/i.test(value) && !/twitch\.tv/i.test(value))) return void analyze(value);
    const channel = value.replace(/^https?:\/\//i, "").replace(/^(www\.|m\.)?twitch\.tv\//i, "").split(/[/?#]/)[0].replace(/^@/, "");
    void work("VODs werden geladen", async () => setVods(await api<Vod[]>(`twitch/${encodeURIComponent(channel)}`)));
  };
  const send = (file?: File) =>
    file && work("Upload 0 %", async () => {
      const query = new URLSearchParams({ name: file.name, options: JSON.stringify(options()) });
      const project = await upload<Project>(`upload?${query}`, file, (s) => setBusy(`Upload ${Math.round(s * 100)} %`));
      router.push(`/project/${project.id}`);
    });
  const remove = async (p: Project) => {
    if (!confirm(`„${p.title}“ mit allen Clips und Exporten endgültig löschen?`)) return;
    try { await api(`projects/${p.id}`, "DELETE"); await load(); } catch (e) { setError(message(e)); }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-14">
      <h1 className="text-3xl leading-tight font-bold sm:text-5xl">Langes Video rein, fertige Shorts raus</h1>
      <form className="mt-7 flex flex-col gap-3 sm:flex-row" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Input aria-label="YouTube-Link, Twitch-VOD oder Twitch-Kanal" placeholder="YouTube-Link, Twitch-VOD oder Twitch-Kanal" value={text} onChange={(e) => { setText(e.target.value); setVods(null); }} className="h-13! text-base! sm:flex-1" />
        <Button tone="main" type="submit" disabled={!!busy} className="h-13 px-6 text-base">{busy || (text.trim() && !isVideoLink(text) && !/^https?:/i.test(text) ? "VODs anzeigen" : "Clips automatisch finden")}</Button>
      </form>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 text-sm text-mute">
        <button type="button" disabled={!!busy || !isVideoLink(text)} title={isVideoLink(text) ? undefined : "Füge zuerst einen Videolink ein"} onClick={() => save(text.trim())} className="flex min-h-10 items-center gap-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-60"><Download size={16} /> Ganzes Video laden</button>
        <label className="flex min-h-10 items-center gap-2 underline-offset-4 focus-within:underline hover:text-text">
          <Upload size={16} /> Eigene Videodatei hochladen
          <input type="file" className="sr-only" accept="video/*,.mkv,.ts,.flv" disabled={!!busy} onChange={(e) => { void send(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <span>Lade nur Videos hoch, an denen du die Rechte hast. Bei Links prüft die App vorher den Kanal.</span>
      </div>

      <details className="mt-3 text-sm">
        <summary className="py-2 text-mute hover:text-text">Einstellungen für die Suche</summary>
        <div className="mt-2 grid grid-cols-2 gap-4 lg:grid-cols-5">
          <Field label="Anzahl Clips"><Select value={count} onChange={(e) => setCount(e.target.value)}>{[3, 5, 6, 8, 10].map((n) => <option key={n}>{n}</option>)}</Select></Field>
          <Field label="Von"><Input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="0:00" /></Field>
          <Field label="Bis"><Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Ende" /></Field>
          <Field label="Sprache"><Select value={language} onChange={(e) => setLanguage(e.target.value)}><option value="">Automatisch</option><option value="de">Deutsch</option><option value="en">Englisch</option><option value="tr">Türkisch</option><option value="es">Spanisch</option><option value="fr">Französisch</option></Select></Field>
          {health?.transcribe === "openai" ? null : (
            <Field label="Genauigkeit"><Select value={whisper} onChange={(e) => setWhisper(e.target.value)}><option value="">Standard ({health?.whisper ?? "small"})</option><option value="base">Schnell</option><option value="small">Mittel</option><option value="medium">Genau</option><option value="large-v3">Sehr genau, langsam</option></Select></Field>
          )}
        </div>
      </details>

      <div className="mt-5 space-y-3">
        {error ? <Notice tone="error">{error}</Notice> : null}
        {health && !health.ffmpeg ? <Notice tone="error">ffmpeg fehlt. Installiere es wie im README beschrieben und starte die App neu.</Notice> : null}
        {health && !health.claude && !health.localAi ? <Notice>Die kostenlose KI fehlt noch, Clips werden bis dahin nur nach Lautstärke und Sprechtempo ausgewählt. Beende die App und öffne „Clip Studio starten“ noch einmal, dann wird sie installiert. Alternativ lädst du sie von <a className="text-aqua underline" href="https://ollama.com/download" target="_blank" rel="noreferrer">ollama.com</a>.</Notice> : null}
      </div>

      {vods ? (
        <section className="mt-9">
          <h2 className="text-xl font-semibold">Letzte VODs</h2>
          {vods.length ? (
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {vods.map((v) => (
                <li key={v.url} className="overflow-hidden rounded-xl bg-panel">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {v.thumbnail ? <img src={v.thumbnail} alt="" className="aspect-video w-full bg-raised object-cover" /> : <div className="aspect-video bg-raised" />}
                  <div className="p-3">
                    <p className="line-clamp-2 text-sm font-medium">{v.title}</p>
                    <p className="mt-1 text-sm text-mute">{clock(v.duration)} Std.{v.date ? `, ${new Date(v.date * 1000).toLocaleDateString("de-DE")}` : ""}</p>
                    <Button className="mt-3 w-full" disabled={!!busy} onClick={() => analyze(v.url)}>Clips finden</Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-mute">Dieser Kanal hat keine gespeicherten VODs.</p>}
        </section>
      ) : null}

      <TwitchClips />

      <section className="mt-12">
        <h2 className="text-xl font-semibold">Projekte</h2>
        {projects?.length === 0 ? <p className="mt-3 text-mute">Noch keine Projekte. Füge oben einen Link ein, um zu starten.</p> : null}
        <ul className="mt-3 divide-y divide-line">
          {projects?.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-1">
              <Link href={`/project/${p.id}`} className="min-w-0 flex-1 py-3 hover:text-aqua">
                <span className="block truncate font-medium">{p.title}</span>
                <span className="mt-0.5 block text-sm text-mute">
                  {p.status === "done" ? `${p.clipCount} ${p.clipCount === 1 ? "Clip" : "Clips"}${p.duration ? ` aus ${clock(p.duration)}` : ""}${p.options.auto ? ", automatisch gefunden" : ""}` : p.status === "failed" ? p.error : p.step}
                </span>
                {p.status === "running" ? <span className="mt-2 block max-w-sm"><Bar value={p.progress} label={p.step} /></span> : null}
              </Link>
              <button type="button" aria-label={`${p.title} löschen`} onClick={() => remove(p)} className="grid size-10 place-items-center rounded-lg text-mute hover:bg-panel hover:text-coral"><Trash2 size={17} /></button>
            </li>
          ))}
        </ul>
      </section>
      <p className="mt-12 text-sm text-mute">Clip Studio, Version {VERSION}</p>
    </main>
  );
}
