"use client";
import { CalendarPlus } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, message } from "../lib/api";
import type { Offer, Planner } from "../lib/types";
import { Button, Notice } from "./ui";

/** Legt Clips als Entwurf auf die nächsten freien Termine. Hochgeladen wird erst nach der Freigabe im Planer. */
export async function planClips(ids: string[]) {
  const { settings } = await api<Planner>("planner");
  await api("planner/posts", "POST", { clipIds: ids.slice(0, 50), platforms: settings.platforms.length ? settings.platforms : ["youtube"], again: true });
}

export function useOffers(every: number) {
  const [offers, setOffers] = useState<Offer[]>([]);
  const load = useCallback(async () => {
    try { setOffers(await api<Offer[]>("offers")); } catch { /* der Worker startet noch */ }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(load, every);
    return () => clearInterval(timer);
  }, [load, every]);
  return { offers, load };
}

/** Meldet sich auf jeder Seite, sobald ein Clip fertig gerendert ist. Im Planer übernimmt das die Liste. */
export function PlanOffer() {
  const path = usePathname();
  const router = useRouter();
  const { offers, load } = useOffers(4000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fresh = offers.filter((o) => !o.seen);
  if (path === "/planer" || !fresh.length) return null;
  const ids = fresh.map((o) => o.id);
  const act = async (job: () => Promise<unknown>, done?: () => void) => {
    setBusy(true);
    setError("");
    try { await job(); done?.(); } catch (e) { setError(message(e)); }
    await load();
    setBusy(false);
  };
  return (
    <>
      <div className="h-48" aria-hidden />
      <section role="status" className="fixed inset-x-3 bottom-3 z-40 rounded-xl border border-aqua bg-panel p-4 shadow-2xl sm:right-5 sm:bottom-5 sm:left-auto sm:w-96">
        <h2 className="font-semibold">{fresh.length === 1 ? "Clip ist fertig. Gleich einplanen?" : `${fresh.length} Clips sind fertig. Gleich einplanen?`}</h2>
        <ul className="mt-1 text-sm text-mute">
          {fresh.slice(0, 3).map((o) => <li key={o.id} className="truncate">{o.title}{o.again ? " (neue Fassung)" : ""}</li>)}
          {fresh.length > 3 ? <li>und {fresh.length - 3} weitere</li> : null}
        </ul>
        {error ? <div className="mt-2"><Notice tone="error">{error}</Notice></div> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button tone="main" disabled={busy} onClick={() => act(() => planClips(ids), () => router.push("/planer"))}><CalendarPlus size={16} /> {fresh.length === 1 ? "Einplanen" : "Alle einplanen"}</Button>
          <Button tone="quiet" disabled={busy} onClick={() => act(() => api("offers", "POST", { clipIds: ids, answer: "later" }))}>Später</Button>
        </div>
      </section>
    </>
  );
}

/** Oben im Planer: alles, was fertig ist und noch keinen Termin hat. */
export function OfferList({ onPlanned }: { onPlanned: () => void | Promise<void> }) {
  const { offers, load } = useOffers(5000);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try { await job(); } catch (e) { setError(message(e)); }
    await Promise.all([load(), onPlanned()]);
    setBusy(false);
  };
  if (!offers.length) return error ? <div className="mb-7"><Notice tone="error">{error}</Notice></div> : null;
  return (
    <div className="mb-8 rounded-xl border border-aqua p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Fertig gerendert, noch nicht geplant</h2>
        {offers.length > 1 ? <Button tone="main" disabled={busy} onClick={() => act(() => planClips(offers.map((o) => o.id)))}>Alle {offers.length} einplanen</Button> : null}
      </div>
      {error ? <div className="mt-2"><Notice tone="error">{error}</Notice></div> : null}
      <ul className="mt-2 max-h-96 divide-y divide-line overflow-y-auto">
        {offers.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
            <span className="min-w-0 flex-1 basis-48"><span className="block truncate text-sm font-medium">{o.title}</span><span className="block truncate text-xs text-mute">{[o.project, o.seconds ? `${String(o.seconds).replace(".", ",")} s` : "", o.again ? "neue Fassung, die alte ist schon hochgeladen" : ""].filter(Boolean).join(", ")}</span></span>
            <span className="flex gap-1">
              <Button disabled={busy} onClick={() => act(() => planClips([o.id]))}><CalendarPlus size={15} /> Einplanen</Button>
              <Button tone="quiet" disabled={busy} onClick={() => act(() => api("offers", "POST", { clipIds: [o.id], answer: "no" }))}>Nicht planen</Button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
