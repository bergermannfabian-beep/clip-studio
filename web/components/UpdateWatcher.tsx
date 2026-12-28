"use client";
import { useEffect, useState } from "react";
import type { Health } from "../lib/types";

/** Lädt die Seite neu, sobald die App eine andere Version meldet. Wer gerade tippt, bekommt einen Knopf. */
export function UpdateWatcher() {
  const [state, setState] = useState<"ok" | "away" | "new">("ok");
  useEffect(() => {
    let first = "";
    let misses = 0;
    const timer = setInterval(async () => {
      const health = await fetch("/api/health", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<Health>) : null)).catch(() => null);
      if (!health) { if (++misses >= 2) setState("away"); return; }
      misses = 0;
      first ||= health.version;
      if (health.version === first) return setState("ok");
      const typing = document.activeElement?.matches("input:not([type=checkbox]):not([type=range]), textarea, select");
      if (typing) setState("new"); else location.reload();
    }, 5000);
    return () => clearInterval(timer);
  }, []);
  if (state === "ok") return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-3 bg-raised px-4 py-2.5 text-sm">
      {state === "away" ? "Die App startet neu oder wurde beendet. Diese Seite verbindet sich von selbst wieder." : <>Eine neue Version ist da. <button type="button" className="font-semibold text-aqua underline" onClick={() => location.reload()}>Jetzt neu laden</button></>}
    </div>
  );
}
