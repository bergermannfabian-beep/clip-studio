export type Rect = { x: number; y: number; w: number; h: number };
/** Mitte der Untertitel als Anteil von Breite und Höhe. */
export type Point = { x: number; y: number };
export type Word = { word: string; start: number; end: number };
/** Größe (1 = füllt das Feld wie bisher) und Verschiebung als Anteil des Feldes. */
export type View = { s: number; x: number; y: number };
export type Part = "face" | "game" | "full";
export type Views = Partial<Record<Part, View | null>>;
export type CaptionMode = "bottom" | "seam" | "free" | "off";
export type LayoutMode = "split" | "crop";

/** Abspann mit Logo. Fehlt er in einem gespeicherten Style, gelten die Vorgaben aus timeline.ts. */
export type Outro = { enabled: boolean; headline: string; button: string; done: string; volume: number };

export type Preset = {
  id: string;
  name: string;
  layout: { mode: LayoutMode; faceShare: number; view?: Views | null };
  captions: {
    enabled: boolean; font: string; size: number; color: string; activeColor: string; outlineColor: string;
    outline: number; bottomPct: number; maxWords: number; uppercase: boolean; pop: boolean;
    pos?: Point | null;
  };
  pacing: {
    removeSilence: boolean; maxPauseSec: number; zoom: boolean; zoomFactor: number; zoomEverySec: number;
    sfx: boolean; sfxVolume: number;
  };
  brand: {
    primary: string; accent: string; ground: string; watermarkText: string; watermarkImage: string;
    watermarkOpacity: number;
  };
  hook: { enabled: boolean; seconds: number };
  audio: { lufs: number; musicFile: string; musicDb: number };
  export: { fps: 30 | 60 };
  outro?: Partial<Outro>;
};
export type PresetBook = { defaultPresetId: string; presets: Preset[] };

export type RenderState = {
  status: "queued" | "running" | "done" | "failed"; progress: number; error: string | null;
  lufs?: number; seconds?: number; size?: number; at?: number; stale?: boolean;
};

export type Clip = {
  id: string; projectId: string; status: "preparing" | "ready" | "failed"; error: string | null;
  presetId: string | null; layout: LayoutMode | null; twitchId?: string; cutPauses?: boolean | null; captionMode?: CaptionMode | null; captionPos?: Point | null; view?: Views | null; outro?: boolean | null; selected: boolean; render: RenderState | null;
  title: string; startSec: number; endSec: number; score: number; reason: string; suggestedHook: string;
  hookTitles: string[]; tiktokCaption: string; shortsTitle: string; shortsDescription: string; hashtags: string[];
  media?: string; poster?: string; mediaStart: number; mediaDuration: number; width: number; height: number;
  waveform: number[]; loud: [number, number][]; words: Word[];
  faceRect: Rect | null; gameRect: Rect | null; cropTrack: { t: number; x: number; cut: boolean }[];
};

export type Project = {
  id: string; kind: "url" | "file"; url: string | null; title: string; channel?: string; thumbnail?: string;
  status: "queued" | "running" | "done" | "failed" | "rights"; step: string; progress: number; error: string | null;
  note: string | null; duration: number; presetId: string; scoredBy: "claude" | "ai" | "local" | null; created: number;
  clipCount?: number; saved?: string; recording?: boolean; size?: number; height?: number; options: { mode?: string; auto?: boolean };
};

export type Channel = {
  id: string; platform: "youtube" | "twitch"; name: string; url: string; status: "green" | "yellow" | "red";
  watch: { on: boolean | null; checkedAt: number | null; error: string | null };
  clipWatch: { on: boolean | null; checkedAt: number | null; error: string | null };
  handles: Record<Platform, string | null>;
  canSearch: boolean; checking: boolean; error: string | null; credit: string; request: string;
  auto: { verdict: string; summary: string; sourceUrl: string; quote: string; rules: string[]; at: number } | null;
  manual: { decision: "own" | "allowed" | "blocked"; note: string; at: number } | null;
};
export type Platform = "youtube" | "tiktok";
export type Post = {
  id: string; clipId: string; projectId: string; clipTitle: string; platform: Platform; publishAt: number;
  status: "draft" | "planned" | "uploading" | "scheduled" | "inbox" | "done" | "failed";
  error: string | null; note: string | null; remoteId: string | null; title: string; description: string;
  creator: { channelId: string; name: string; handle: string | null; searching: boolean } | null;
};
export type Offer = { id: string; projectId: string; title: string; project: string; seconds: number; at: number; seen: boolean; again: boolean };
export type PlannerSettings = {
  times: string[]; weekdays: number[]; platforms: Platform[]; autopilot: boolean; category: string; madeForKids: boolean; linkInTitle: boolean;
};
export type Planner = {
  accounts: Record<Platform, { configured: boolean; connected: boolean; name: string | null }>;
  settings: PlannerSettings; posts: Post[];
};
export type TrendClip = {
  id: string; url: string; title: string; views: number; at: number; duration: number; thumbnail: string; login: string; name: string;
  viewers: number; size: "small" | "medium" | "large"; rights: "green" | "yellow" | "red"; loaded: boolean;
};
export type TrendSettings = { hours: number; size: "mix" | "small" | "medium" | "large"; count: number; auto: boolean; autoLoad: boolean };
export type Trends = {
  clips: TrendClip[]; running: boolean; at: number | null; error: string | null; step: string; progress: number; checked?: number;
  ready: boolean; settings: TrendSettings;
};
export type Discovery = {
  topic: string; language: string; running: boolean; error: string | null; at: number | null;
  programs: { id: string; name: string; platform: string; channelUrl: string; programUrl: string; official: boolean; summary: string; pay: string; rules: string[] }[];
};

export type Health = {
  version: string;
  ffmpeg: boolean; claude: boolean; localAi: boolean; claudeModel: string; transcribe: string; whisper: string; twitchApi: boolean;
};
export type Vod = { url: string; title: string; duration: number; date: number | null; thumbnail: string | null };

export type StudioProps = {
  clip: Clip | null; preset: Preset; mediaBase: string; assetBase: string; safeZone: boolean;
  /** Beim Rendern mischt der Worker den Ton des Abspanns selbst dazu. */
  mixOutro?: boolean;
};
