"use client";
import { useState } from "react";
import { api, message } from "../lib/api";
import type { Platform } from "../lib/types";
import { Button, Input } from "./ui";

const NAMES: Record<Platform, string> = { youtube: "YouTube", tiktok: "TikTok" };

/** Zeigt, als wer der Original-Kanal verlinkt wird, und lässt den @-Namen ändern. */
export function HandleField({ channelId, name, platform, handle, searching = false, onChange }: {
  channelId: string; name: string; platform: Platform; handle: string | null; searching?: boolean; onChange: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const save = async (value: string) => {
    setError("");
    try { await api(`channels/${encodeURIComponent(channelId)}/handle`, "PUT", { platform, name: value }); setOpen(false); } catch (e) { setError(message(e)); }
    await onChange();
  };
  if (searching && handle === null) return <p className="text-sm text-mute">{NAMES[platform]}-Name von {name} wird gesucht</p>;
  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-center gap-x-1">
        <span className={handle === null ? "text-[#FFD28A]" : "text-mute"}>
          {handle ? <>Verlinkt auf {NAMES[platform]}: <span className="font-semibold text-aqua">{handle}</span></>
            : handle === "" ? `${name} hat kein ${NAMES[platform]}-Konto, genannt wird nur der Name.`
              : `${NAMES[platform]}-Name von ${name} fehlt, so wird der Kanal nicht verlinkt.`}
        </span>
        {!open ? <Button tone="quiet" onClick={() => { setText(handle ?? ""); setOpen(true); }}>{handle === null ? "Eintragen" : "Ändern"}</Button> : null}
      </div>
      {open ? (
        <form className="mt-1 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void save(text); }}>
          <div className="min-w-44 flex-1"><Input autoFocus aria-label={`${NAMES[platform]}-Name von ${name}`} value={text} maxLength={200} placeholder="@name oder Link zum Kanal" onChange={(e) => setText(e.target.value)} /></div>
          <Button type="submit" tone="main" disabled={!text.trim()}>Speichern</Button>
          <Button type="button" onClick={() => void save("")}>Hat kein Konto</Button>
          <Button type="button" tone="quiet" onClick={() => setOpen(false)}>Abbrechen</Button>
        </form>
      ) : null}
      {error ? <p className="mt-1 text-coral">{error}</p> : null}
    </div>
  );
}
