"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, message } from "../lib/api";
import type { Project } from "../lib/types";
import { Button, Field, Input, Notice, Select, Toggle } from "./ui";

export function TwitchClips() {
  const router = useRouter();
  const [channel, setChannel] = useState("");
  const [hours, setHours] = useState("168");
  const [order, setOrder] = useState("new");
  const [count, setCount] = useState("10");
  const [autoRender, setAutoRender] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const start = async () => {
    setError("");
    setBusy(true);
    try {
      const project = await api<Project>("twitch-clips", "POST", { channel, hours: Number(hours), order, count: Number(count), autoRender });
      router.push(`/project/${project.id}`);
    } catch (e) { setError(message(e)); setBusy(false); }
  };
  return (
    <section className="mt-12">
      <h2 className="text-xl font-semibold">Twitch-Clips laden</h2>
      <p className="mt-1 text-sm text-mute">Holt fertige Clips eines Kanals und macht daraus Shorts mit Untertiteln.</p>
      <form className="mt-4 grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(0,1fr)_170px_150px_90px_auto]" onSubmit={(e) => { e.preventDefault(); if (channel.trim()) void start(); }}>
        <div className="col-span-2 lg:col-span-1"><Field label="Twitch-Kanal"><Input value={channel} placeholder="twitch.tv/kanalname" onChange={(e) => setChannel(e.target.value)} /></Field></div>
        <Field label="Zeitraum"><Select value={hours} onChange={(e) => setHours(e.target.value)}><option value="24">Letzte 24 Stunden</option><option value="48">Letzte 2 Tage</option><option value="72">Letzte 3 Tage</option><option value="168">Letzte Woche</option></Select></Field>
        <Field label="Reihenfolge"><Select value={order} onChange={(e) => setOrder(e.target.value)}><option value="new">Neueste</option><option value="views">Meistgesehen</option></Select></Field>
        <Field label="Anzahl"><Select value={count} onChange={(e) => setCount(e.target.value)}>{[5, 10, 20, 50].map((n) => <option key={n}>{n}</option>)}</Select></Field>
        <Button tone="main" type="submit" disabled={busy || !channel.trim()}>{busy ? "Startet" : "Clips laden"}</Button>
      </form>
      <div className="mt-2"><Toggle label="Alle gleich als Short rendern" checked={autoRender} onChange={setAutoRender} /></div>
      {error ? <div className="mt-3"><Notice tone="error">{error}</Notice></div> : null}
    </section>
  );
}
