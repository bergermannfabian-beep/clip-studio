import type { NextRequest } from "next/server";

/** Reicht alle /api-Aufrufe an den Worker weiter, auch Uploads und Video-Streams (Range). */
const WORKER = `http://127.0.0.1:${process.env.WORKER_PORT ?? "8787"}`;
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function forward(request: NextRequest): Promise<Response> {
  if (!["localhost", "127.0.0.1"].includes((request.headers.get("host") ?? "").split(":")[0])) {
    return Response.json({ error: "Die App ist nur auf diesem Computer erreichbar." }, { status: 403 });
  }
  const origin = request.headers.get("origin");
  if (request.method !== "GET" && origin && new URL(origin).host !== request.headers.get("host")) {
    return Response.json({ error: "Anfragen von fremden Seiten sind nicht erlaubt." }, { status: 403 });
  }
  const headers = new Headers();
  for (const name of ["content-type", "range", "if-range", "if-none-match", "if-modified-since"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const body = request.method === "GET" ? undefined : request.body;
  try {
    const reply = await fetch(WORKER + request.nextUrl.pathname + request.nextUrl.search, {
      method: request.method, headers, body, cache: "no-store", signal: request.signal,
      ...(body ? { duplex: "half" } : {}),
    } as RequestInit);
    return new Response(reply.body, { status: reply.status, headers: reply.headers });
  } catch {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return Response.json({ error: "Der Video-Worker läuft nicht. Starte die App mit „npm start“ neu." }, { status: 503 });
  }
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };
