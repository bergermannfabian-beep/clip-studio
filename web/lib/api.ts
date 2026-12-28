export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const raw = body instanceof Blob;
  const reply = await fetch(`/api/${path}`, {
    method,
    headers: body && !raw ? { "content-type": "application/json" } : undefined,
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const data = await reply.json().catch(() => null);
  if (!reply.ok) throw new Error(data?.error ?? "Die Eingabe konnte nicht verarbeitet werden.");
  return data as T;
}

/** Upload mit Fortschritt; fetch meldet den im Browser nicht zuverlässig. */
export function upload<T>(path: string, file: File, onProgress: (share: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `/api/${path}`);
    request.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    request.onerror = () => reject(new Error("Der Upload wurde unterbrochen."));
    request.onload = () => {
      let data: { error?: string } | null = null;
      try { data = JSON.parse(request.responseText); } catch { /* leere Antwort */ }
      if (request.status < 300) resolve(data as T);
      else reject(new Error(data?.error ?? "Der Upload ist fehlgeschlagen."));
    };
    request.send(file);
  });
}

export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function clock(seconds: number, tenths = false): string {
  const s = Math.max(0, tenths ? Math.round(seconds * 10) / 10 : Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = (s % 60).toFixed(tenths ? 1 : 0).padStart(tenths ? 4 : 2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}

/** „1:02:30“, „12:30“ oder „45“ in Sekunden. */
export function parseClock(text: string): number | null {
  if (!text.trim()) return null;
  if (!/^\d+(:\d{1,2}){0,2}$/.test(text.trim())) return NaN;
  return text.trim().split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}
