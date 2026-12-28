"use client";
import { Download, Square } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Bar, Button, Field, Notice, Select } from "../../components/ui";
import { api, clock, message } from "../../lib/api";
import type { Project } from "../../lib/types";

const size = (bytes = 0) => (bytes > 1e9 ? `${(bytes / 1e9).toFixed(1).replace(".", ",")} GB` : `${Math.round(bytes / 1e6)} MB`);

export default function Downloads() {
  const router = useRouter();
  const [items, setItems] = useState<Project[] | null>(null);
  const [text, setText] = useState("");
  const [quality, setQuality] = useState("1080");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => api<Project[]>("projects").then((l) => setItems(l.filter((p) => p.options.mode === "download"))).catch((e) => setError(message(e))), []);
  useEffect(() => { void load(); const timer = setInterval(load, 2000); return () => clearInterval(timer); }, [load]);

  const run = async (job: () => Promise<unknown>) => {
    setError("");
    setBusy(true);
    try { await job(); } catch (e) { setError(message(e)); }
    setBusy(false);
    await load();
  };
  const urls = text.split(/\s+/).filter(Boolean);
  const start = () => run(async () => { await api("download", "POST", { urls, quality }); setText(""); });
  const remove = (p: Project) => { if (confirm(`„${p.title}“ endgültig löschen?`)) void run(() => api(`projects/${p.id}`, "DELETE")); };

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-bold">Videos und Streams laden</h1>
      <form className="mt-6" onSubmit={(e) => { e.preventDefault(); if (urls.length) void start(); }}>
        <label className="text-sm text-mute" htmlFor="links">Links von YouTube oder Twitch, einer pro Zeile</label>
        <textarea id="links" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={"https://www.youtube.com/watch?v=…\nhttps://www.twitch.tv/kanalname"} className="mt-1.5 w-full rounded-lg border border-line bg-deep px-3 py-2.5 leading-relaxed placeholder:text-mute/70" />
        <div className="mt-3 grid items-end gap-3 sm:grid-cols-[220px_auto] sm:justify-between">
          <Field label="Qualität"><Select value={quality} onChange={(e) => setQuality(e.target.value)}><option value="1080">Bis 1080p</option><option value="720">Bis 720p, kleiner</option><option value="best">Beste verfügbare</option><option value="audio">Nur Ton (M4A)</option></Select></Field>
          <Button tone="main" type="submit" disabled={busy || !urls.length || urls.length > 20}>{urls.length > 20 ? "Höchstens 20 Links" : urls.length > 1 ? `${urls.length} Links laden` : "Laden"}</Button>
        </div>
      </form>
      <p className="mt-3 text-sm leading-relaxed text-mute">Läuft gerade ein Livestream, wird er ab jetzt aufgenommen. Bei jedem neuen Kanal prüft die App zuerst die Rechte.</p>
      {error ? <div className="mt-4"><Notice tone="error">{error}</Notice></div> : null}

      <ul className="mt-9 divide-y divide-line">
        {items?.map((p) => (
          <li key={p.id} className="py-4">
            <p className="font-medium [overflow-wrap:anywhere]">{p.title}</p>
            <p className={`mt-0.5 text-sm ${p.status === "failed" ? "text-coral" : "text-mute"}`} aria-live="polite">
              {p.recording ? <><span className="mr-1.5 inline-block size-2.5 rounded-full bg-coral" aria-hidden />Aufnahme läuft, {clock(p.duration)}, {size(p.size)}</>
                : p.status === "done" ? `${[p.channel, clock(p.duration), p.height ? `${p.height}p` : "nur Ton", size(p.size)].filter(Boolean).join(", ")}`
                : p.status === "rights" ? "Wartet auf deine Freigabe für diesen Kanal" : p.status === "failed" ? p.error : p.step}
            </p>
            {p.note ? <p className="mt-1 text-sm text-mute">{p.note}</p> : null}
            {p.status === "running" && !p.recording ? <div className="mt-2.5"><Bar value={p.progress} label={p.step} /></div> : null}
            <div className="mt-2.5 flex flex-wrap gap-2">
              {p.recording ? <Button onClick={() => run(() => api(`projects/${p.id}/stop`, "POST"))}><Square size={14} fill="currentColor" /> Aufnahme beenden</Button> : null}
              {p.saved ? <a href={`/api/projects/${p.id}/video`} download className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-aqua px-4 text-sm font-semibold text-deep hover:bg-[#86ebde]"><Download size={16} /> Speichern</a> : null}
              {p.saved && p.height ? <Button disabled={busy} onClick={() => run(async () => { const n = await api<Project>(`projects/${p.id}/clips`, "POST"); router.push(`/project/${n.id}`); })}>Clips daraus finden</Button> : null}
              {p.status === "rights" ? <Link href={`/project/${p.id}`} className="inline-flex min-h-10 items-center rounded-lg bg-raised px-4 text-sm font-semibold hover:bg-line">Rechte klären</Link> : null}
              {p.status === "failed" ? <Button onClick={() => run(() => api(`projects/${p.id}/retry`, "POST"))}>Erneut versuchen</Button> : null}
              {["queued", "running"].includes(p.status) && !p.recording ? <Button tone="quiet" onClick={() => run(() => api(`projects/${p.id}/cancel`, "POST"))}>Abbrechen</Button> : null}
              {["done", "failed", "rights"].includes(p.status) ? <Button tone="quiet" onClick={() => remove(p)}>Löschen</Button> : null}
            </div>
          </li>
        ))}
      </ul>
      {items?.length === 0 ? <p className="text-mute">Noch nichts geladen. Füge oben einen Link ein.</p> : null}
    </main>
  );
}
