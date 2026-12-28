import type { CaptionMode, Clip, Outro, Part, Point, Preset, Rect, View } from "../lib/types";

/** Ein Stück Originalvideo auf der Ausgabe-Zeitachse. Alle Werte in Frames der Komposition. */
export type Segment = { from: number; frames: number; source: number; removed: number };
export type CaptionWord = { text: string; from: number; to: number };
export type CaptionPage = { from: number; to: number; words: CaptionWord[] };
export type Timeline = {
  frames: number; segments: Segment[]; pages: CaptionPage[]; zoomIn: { from: number; to: number }[]; whooshes: number[];
};

const PAD = 0.09;

const OUTRO: Outro = { enabled: true, headline: "Keinen Clip verpassen", button: "Abonnieren", done: "Abonniert", volume: 0.8 };
const OUTRO_SECONDS = 3.4;
export const outroOf = (preset: Preset): Outro => ({ ...OUTRO, ...preset.outro });
export const hasOutro = (clip: Clip | null, preset: Preset): boolean => clip?.outro ?? outroOf(preset).enabled;
export const outroFrames = (clip: Clip | null, preset: Preset, fps: number): number => (hasOutro(clip, preset) ? Math.round(OUTRO_SECONDS * fps) : 0);
/** Länge des fertigen Videos samt Abspann. Ohne Clip: sechs Sekunden Beispiel. */
export const totalFrames = (clip: Clip | null, preset: Preset, fps: number): number => (clip ? buildTimeline(clip, preset, fps).frames : fps * 6) + outroFrames(clip, preset, fps);

/** Pausen ohne Sprache, außer dort, wo es laut ist (Lachen, Schreien, Hype). */
function pauses(clip: Clip, maxPause: number): [number, number][] {
  const start = clip.startSec - clip.mediaStart;
  const end = clip.endSec - clip.mediaStart;
  const words = clip.words
    .map((w) => [w.start - clip.mediaStart, w.end - clip.mediaStart] as const)
    .filter(([a, b]) => b > start && a < end);
  if (!words.length) return [];
  const gaps: [number, number][] = [];
  let last = start;
  for (const [a, b] of [...words, [end, end] as const]) {
    if (a - last > maxPause) gaps.push([last + PAD, a - PAD]);
    last = Math.max(last, b);
  }
  return gaps
    .flatMap(([a, b]) => {
      let parts: [number, number][] = [[a, b]];
      for (const [la, lb] of clip.loud) {
        parts = parts.flatMap(([x, y]): [number, number][] =>
          lb <= x || la >= y ? [[x, y]] : [[x, Math.min(y, la)], [Math.max(x, lb), y]],
        );
      }
      return parts;
    })
    .filter(([a, b]) => b - a > 0.15);
}

/** Fertige Twitch-Clips bleiben ganz: In den Sprechpausen läuft oft genau das, worauf reagiert wird. */
export const cutsPauses = (clip: Clip, preset: Preset): boolean => clip.cutPauses ?? (preset.pacing.removeSilence && !clip.twitchId);

/** Von Hand verschoben geht vor. Sonst stehen Untertitel bei Twitch-Clips im Split-Screen auf der Trennlinie, damit sie das Video nicht verdecken. */
export const captionMode = (clip: Clip | null, preset: Preset, split: boolean): CaptionMode => {
  const mode = clip?.captionMode ?? (preset.captions.pos ? "free" : clip?.twitchId ? "seam" : "bottom");
  return mode === "seam" && !split ? "bottom" : mode;
};

/** Mitte der Untertitel im Bild, egal wie sie platziert wurden. */
export function captionPoint(clip: Clip | null, preset: Preset, split: boolean): Point {
  const mode = captionMode(clip, preset, split);
  if (mode === "seam") return { x: 0.5, y: preset.layout.faceShare };
  const moved = mode === "free" ? clip?.captionPos ?? preset.captions.pos : null;
  return moved ?? { x: 0.5, y: 1 - preset.captions.bottomPct / 100 };
}

export function buildTimeline(clip: Clip, preset: Preset, fps: number): Timeline {
  const start = Math.max(0, clip.startSec - clip.mediaStart);
  const end = Math.min(clip.mediaDuration, clip.endSec - clip.mediaStart);
  const cuts = cutsPauses(clip, preset) ? pauses(clip, preset.pacing.maxPauseSec) : [];

  const segments: Segment[] = [];
  let cursor = start;
  let frame = 0;
  let removed = 0;
  const push = (to: number) => {
    const source = Math.round(cursor * fps);
    const frames = Math.round(to * fps) - source;
    if (frames > 1) {
      segments.push({ from: frame, frames, source, removed });
      frame += frames;
    }
  };
  for (const [a, b] of cuts) {
    push(a);
    cursor = b;
    removed = b - a;
  }
  push(end);
  if (!segments.length) segments.push({ from: 0, frames: Math.max(1, Math.round((end - start) * fps)), source: Math.round(start * fps), removed: 0 });
  const total = segments.at(-1)!.from + segments.at(-1)!.frames;

  const place = (sec: number): number => {
    const f = sec * fps;
    for (const s of segments) {
      if (f < s.source) return s.from;
      if (f <= s.source + s.frames) return s.from + f - s.source;
    }
    return total;
  };

  // Untertitel-Seiten
  const pages: CaptionPage[] = [];
  let page: CaptionWord[] = [];
  const flush = () => {
    if (page.length) pages.push({ from: page[0].from, to: page.at(-1)!.to, words: page });
    page = [];
  };
  const spoken = clip.words.filter((w) => w.word.trim() && (w.start + w.end) / 2 >= clip.startSec && (w.start + w.end) / 2 <= clip.endSec);
  for (const w of spoken) {
    const word = { text: w.word.trim(), from: place(w.start - clip.mediaStart), to: place(w.end - clip.mediaStart) };
    const chars = page.reduce((n, p) => n + p.text.length + 1, 0) + word.text.length;
    if (page.length && (page.length >= preset.captions.maxWords || chars > 20 || word.from - page.at(-1)!.to > fps * 0.5)) flush();
    page.push(word);
    if (/[.!?…]$/.test(word.text)) flush();
  }
  flush();
  // Seiten stehen bis zur nächsten, höchstens 0,6 s länger
  pages.forEach((p, i) => {
    p.to = Math.max(p.from + 1, Math.min(pages[i + 1]?.from ?? total, p.to + fps * 0.6));
  });

  // Zoom-Wechsel: im Takt, aber auf den nächsten Schnitt gelegt
  const beats: number[] = [];
  const step = preset.pacing.zoomEverySec * fps;
  for (let t = step; t < total - fps; t += step) {
    const near = segments.map((s) => s.from).filter((f) => f > 0 && Math.abs(f - t) < fps);
    beats.push(near.length ? near.reduce((a, b) => (Math.abs(a - t) < Math.abs(b - t) ? a : b)) : Math.round(t));
  }
  const zoomIn = preset.pacing.zoom
    ? beats.flatMap((from, i) => (i % 2 ? [] : [{ from, to: beats[i + 1] ?? total }]))
    : [];

  // Whoosh nur bei deutlichen Sprüngen und nie dicht hintereinander
  const whooshes: number[] = [];
  if (preset.pacing.sfx) {
    for (const s of segments) {
      if (s.removed >= 1 && s.from - (whooshes.at(-1) ?? -Infinity) > fps * 4) whooshes.push(s.from);
    }
  }
  return { frames: total, segments, pages, zoomIn, whooshes };
}

/** Split-Screen braucht eine Facecam. Ohne Fund wird der ganze Bildausschnitt benutzt. */
export function activeLayout(clip: Clip | null, preset: Preset): "split" | "crop" {
  const wanted = clip?.layout ?? preset.layout.mode;
  return wanted === "split" && clip && !clip.faceRect ? "crop" : wanted;
}

export function defaultGameRect(clip: Clip, preset: Preset): Rect {
  const target = 1080 / (1920 * (1 - preset.layout.faceShare));
  const source = clip.width / clip.height;
  return target < source
    ? { x: (1 - target / source) / 2, y: 0, w: target / source, h: 1 }
    : { x: 0, y: (1 - source / target) / 2, w: 1, h: source / target };
}

export const PLAIN: View = { s: 1, x: 0, y: 0 };
export const viewOf = (clip: Clip, preset: Preset, part: Part): View => clip.view?.[part] ?? preset.layout.view?.[part] ?? PLAIN;

/** Lage des ganzen Originalbilds im Feld. Größer als das Feld: keine Lücke am Rand. Kleiner: Es bleibt ganz im Feld. */
export function placeImage(clip: Clip, rect: Rect, width: number, height: number, view: View) {
  const scale = view.s * Math.max(width / (rect.w * clip.width), height / (rect.h * clip.height));
  const w = clip.width * scale;
  const h = clip.height * scale;
  const inside = (v: number, room: number) => Math.min(Math.max(0, room), Math.max(Math.min(0, room), v));
  const left = width / 2 - (rect.x + rect.w / 2) * w;
  const top = height / 2 - (rect.y + rect.h / 2) * h;
  const box = { left: inside(left + view.x * width, width - w), top: inside(top + view.y * height, height - h), width: w, height: h };
  return { ...box, view: { s: view.s, x: (box.left - left) / width, y: (box.top - top) / height }, fills: w >= width - 1 && h >= height - 1 };
}

/** Größe, bei der das ganze Original ins Feld passt. */
export const fitScale = (clip: Clip, rect: Rect, width: number, height: number): number =>
  Math.min(width / clip.width, height / clip.height) / Math.max(width / (rect.w * clip.width), height / (rect.h * clip.height));

/** Felder des Layouts mit ihrem Ausschnitt, von oben nach unten. */
export function fields(clip: Clip, preset: Preset): { part: Part; label: string; top: number; height: number; rect: Rect }[] {
  if (activeLayout(clip, preset) === "crop") {
    const w = Math.min(1, 9 / 16 / (clip.width / clip.height));
    return [{ part: "full", label: "Bild", top: 0, height: 1920, rect: { x: (1 - w) / 2, y: 0, w, h: 1 } }];
  }
  const face = Math.round(1920 * preset.layout.faceShare);
  return [
    { part: "face", label: "Facecam", top: 0, height: face, rect: clip.faceRect! },
    { part: "game", label: "Gameplay", top: face, height: 1920 - face, rect: clip.gameRect ?? defaultGameRect(clip, preset) },
  ];
}
