"use client";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { api, message } from "../lib/api";
import type { Channel } from "../lib/types";
import { HandleField } from "./HandleField";
import { Button, CopyText, Input, Notice, Toggle } from "./ui";

const LAMPS = { green: ["#5CE1D0", "Erlaubt"], yellow: ["#FFD28A", "Unklar"], red: ["#FF8A70", "Gesperrt"] } as const;
const MANUAL = { own: "Eigener Kanal", allowed: "Erlaubnis hinterlegt", blocked: "Von dir gesperrt" } as const;

/** Drei Lampen untereinander, nur die gültige leuchtet. Der Text daneben sagt dasselbe. */
const Lamp = ({ status }: { status: Channel["status"] }) => (
  <span className="flex flex-col gap-1 rounded-md bg-deep p-1.5" aria-hidden>
    {(["red", "yellow", "green"] as const).map((s) => <span key={s} className="size-3 rounded-full" style={{ background: s === status ? LAMPS[s][0] : "#1A4855" }} />)}
  </span>
);

const date = (at: number) => new Date(at * 1000).toLocaleDateString("de-DE");

export function ChannelCard({ channel, onChange, open = false, waiting = false }: { channel: Channel; onChange: () => void; open?: boolean; waiting?: boolean }) {
  const [asking, setAsking] = useState(false);
  const [proving, setProving] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const path = `channels/${encodeURIComponent(channel.id)}`;
  const call = async (sub: string, body?: unknown, method = "POST") => {
    setError("");
    try { await api(path + sub, method, body); setProving(false); setNote(""); } catch (e) { setError(message(e)); }
    onChange();
  };
  const decide = (decision: string, text = "") => call("/decision", { decision, note: text });
  const { auto, manual, status } = channel;

  return (
    <article className="rounded-xl bg-panel p-4">
      <div className="flex items-start gap-4">
        <Lamp status={status} />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold"><a href={channel.url} target="_blank" rel="noreferrer" className="hover:text-aqua">{channel.name}</a> <span className="font-normal text-mute">auf {channel.platform === "twitch" ? "Twitch" : "YouTube"}</span></h3>
          <p className="mt-0.5 text-sm" aria-live="polite" style={{ color: LAMPS[status][0] }}>
            {channel.checking ? "Wird im Web geprüft" : manual ? `${LAMPS[status][1]}: ${MANUAL[manual.decision]} am ${date(manual.at)}` : auto ? `${LAMPS[status][1]}, geprüft am ${date(auto.at)}` : "Noch nicht freigegeben"}
          </p>
          {manual?.note ? <p className="mt-2 text-sm leading-relaxed [overflow-wrap:anywhere]">{manual.note}</p> : null}
          {auto ? <p className="mt-2 text-sm leading-relaxed text-mute">{auto.summary}</p> : null}
          {auto?.quote ? <blockquote className="mt-2 border-l-2 border-aqua pl-3 text-sm leading-relaxed">„{auto.quote}“</blockquote> : null}
          {auto?.rules.length ? <ul className="mt-2 list-disc pl-5 text-sm leading-relaxed">{auto.rules.map((r) => <li key={r}>{r}</li>)}</ul> : null}
          {auto?.sourceUrl && /^https?:/.test(auto.sourceUrl) ? <a href={auto.sourceUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-9 items-center gap-1.5 text-sm text-aqua hover:underline">Quelle ansehen <ExternalLink size={14} /></a> : null}
        </div>
      </div>

      {waiting && status !== "green" && !channel.checking ? <p className="mt-3 text-sm leading-relaxed">{status === "red" ? "Dieser Kanal ist gesperrt, deshalb wurde nichts geladen." : auto ? "Keine Erlaubnis gefunden, deshalb wurde noch nichts geladen." : "Dieser Kanal ist neu. Darfst du Clips davon veröffentlichen?"} Sobald du den Kanal freigibst, läuft die Analyse von selbst weiter.</p> : null}
      {channel.error || error ? <div className="mt-3"><Notice tone="error">{error || channel.error}</Notice></div> : null}

      {status === "green" && !open ? (
        <div className="mt-3 rounded-lg bg-deep px-3 py-2">
          <Toggle label="Neue Videos automatisch clippen" checked={!!channel.watch.on} onChange={(on) => call("/watch", { on })} />
          <p className="text-xs leading-relaxed text-mute">
            {channel.watch.on
              ? channel.watch.checkedAt ? `Zuletzt nachgesehen um ${new Date(channel.watch.checkedAt * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr. Neue Clips findest du unter Projekte.` : "Sieht gleich zum ersten Mal nach."
              : "Startet mit dem neuesten Video, sieht dann alle 30 Minuten nach und rendert die 3 besten Clips."}
          </p>
          {channel.watch.on && channel.watch.error ? <p className="mt-1 text-xs leading-relaxed text-coral">{channel.watch.error}</p> : null}
        </div>
      ) : null}
      {status === "green" && !open && manual?.decision !== "own" ? (
        <div className="mt-2 rounded-lg bg-deep px-3 py-2">
          {(["youtube", "tiktok"] as const).map((p) => <HandleField key={p} channelId={channel.id} name={channel.name} platform={p} handle={channel.handles[p]} onChange={onChange} />)}
        </div>
      ) : null}
      {status === "green" && !open && channel.platform === "twitch" ? (
        <div className="mt-2 rounded-lg bg-deep px-3 py-2">
          <Toggle label="Neue Twitch-Clips automatisch laden" checked={!!channel.clipWatch.on} onChange={(on) => call("/clip-watch", { on })} />
          <p className="text-xs leading-relaxed text-mute">Sieht alle 30 Minuten nach und holt bis zu 10 neue Clips aus den letzten 24 Stunden.</p>
          {channel.clipWatch.on && channel.clipWatch.error ? <p className="mt-1 text-xs leading-relaxed text-coral">{channel.clipWatch.error}</p> : null}
        </div>
      ) : null}
      {!channel.checking ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {status !== "green" ? (
            <>
              <Button onClick={() => decide("own")}>Das ist mein Kanal</Button>
              <Button aria-expanded={proving} onClick={() => setProving(!proving)}>Ich habe die Erlaubnis</Button>
              {status === "yellow" ? <Button aria-expanded={asking} onClick={() => setAsking(!asking)}>Anfrage schreiben</Button> : null}
            </>
          ) : null}
          {manual ? <Button tone="quiet" onClick={() => decide("reset")}>Entscheidung zurücknehmen</Button> : null}
          {!manual && status !== "red" ? <Button tone="quiet" onClick={() => decide("blocked")}>Sperren</Button> : null}
          {channel.canSearch ? <Button tone="quiet" onClick={() => call("/check")}>{auto ? "Neu prüfen" : "Im Web prüfen"}</Button>
            : <a href={`https://www.google.com/search?q=${encodeURIComponent(`${channel.name} ${channel.platform} Clips erlaubt Regeln Clipper`)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 px-2 text-sm font-semibold text-mute hover:text-text">Clip-Regeln googeln <ExternalLink size={14} /></a>}
          {!open ? <Button tone="quiet" onClick={() => call("", undefined, "DELETE")}>Entfernen</Button> : null}
        </div>
      ) : null}
      {proving && status !== "green" ? (
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); void decide("allowed", note); }}>
          <label className="text-sm text-mute" htmlFor={`note-${channel.id}`}>Wer hat dir das wann und wo erlaubt? Am besten mit Link.</label>
          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
            <Input id={`note-${channel.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="z. B. Mail vom 27.12.2026, mit Namensnennung" />
            <Button type="submit" tone="main" className="shrink-0">Kanal freigeben</Button>
          </div>
        </form>
      ) : null}
      {asking && status === "yellow" ? <div className="mt-3"><CopyText label="Anfrage" text={channel.request} /></div> : null}
    </article>
  );
}
