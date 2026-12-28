import React, { useMemo } from "react";
import { AbsoluteFill, Audio, Freeze, Sequence, staticFile, useVideoConfig } from "remotion";
import type { StudioProps } from "../lib/types";
import { loadFonts } from "./fonts";
import { HookBanner } from "./HookBanner";
import { LayoutSmartCrop } from "./LayoutSmartCrop";
import { LayoutSplitScreen } from "./LayoutSplitScreen";
import { Outro } from "./Outro";
import { SafeZone } from "./SafeZone";
import { activeLayout, buildTimeline, captionMode, captionPoint, outroFrames, outroOf, type CaptionPage } from "./timeline";
import { Watermark } from "./Watermark";
import { WordByWordCaptions } from "./WordByWordCaptions";

loadFonts();

/** Beispieltext für den Style-Editor, solange noch kein Clip vorhanden ist. */
export const SAMPLE_FRAMES = 180;
const samplePages = (fps: number, perPage: number): CaptionPage[] => {
  const words = "So sehen deine Untertitel im fertigen Clip aus".split(" ");
  const len = (fps * 6) / words.length;
  const pages: CaptionPage[] = [];
  for (let i = 0; i < words.length; i += perPage) {
    const part = words.slice(i, i + perPage).map((text, k) => ({ text, from: (i + k) * len, to: (i + k + 1) * len }));
    pages.push({ from: part[0].from, to: part.at(-1)!.to, words: part });
  }
  return pages;
};

export const ClipComposition: React.FC<StudioProps> = ({ clip, preset, mediaBase, assetBase, safeZone, mixOutro }) => {
  const { fps } = useVideoConfig();
  const timeline = useMemo(() => (clip ? buildTimeline(clip, preset, fps) : null), [clip, preset, fps]);
  const mode = activeLayout(clip, preset);
  const captions = captionMode(clip, preset, mode === "split");
  const Layout = mode === "split" ? LayoutSplitScreen : LayoutSmartCrop;
  const body = timeline?.frames ?? SAMPLE_FRAMES / 30 * fps;
  const ending = outroFrames(clip, preset, fps);
  const picture = (muted: boolean) => clip?.media && timeline ? (
    <Layout clip={clip} preset={preset} src={mediaBase + clip.media} timeline={timeline} muted={muted} />
  ) : (
    <Placeholder split={mode === "split"} share={preset.layout.faceShare} line={preset.brand.primary} ground={preset.brand.ground} />
  );
  return (
    <AbsoluteFill style={{ background: preset.brand.ground }}>
      {picture(false)}
      <Watermark preset={preset} assetBase={assetBase} />
      <HookBanner text={clip ? clip.suggestedHook : "Dein Hook steht hier"} preset={preset} split={mode === "split"} />
      {captions === "off" ? null : <WordByWordCaptions pages={timeline?.pages ?? samplePages(fps, preset.captions.maxWords)} preset={preset} at={captionPoint(clip, preset, mode === "split")} split={mode === "split"} />}
      {timeline?.whooshes.map((from) => (
        <Sequence key={from} from={Math.max(0, from - Math.round(fps * 0.16))} durationInFrames={fps}>
          <Audio src={staticFile("sfx/whoosh.wav")} volume={preset.pacing.sfxVolume} />
        </Sequence>
      ))}
      {ending ? (
        <Sequence from={body} durationInFrames={ending} premountFor={fps}>
          <Outro settings={mixOutro ? { ...outroOf(preset), volume: 0 } : outroOf(preset)} still={<Freeze frame={body - 1}>{picture(true)}</Freeze>} />
        </Sequence>
      ) : null}
      {safeZone ? <SafeZone /> : null}
    </AbsoluteFill>
  );
};

const Placeholder: React.FC<{ split: boolean; share: number; line: string; ground: string }> = ({ split, share, line, ground }) => {
  const label: React.CSSProperties = { display: "grid", placeItems: "center", color: "rgba(255,255,255,.45)", font: "600 44px sans-serif" };
  return split ? (
    <>
      <div style={{ ...label, height: 1920 * share, background: `color-mix(in srgb, ${ground} 84%, white)` }}>Facecam</div>
      <div style={{ height: 6, background: line }} />
      <div style={{ ...label, flex: 1, background: ground }}>Gameplay</div>
    </>
  ) : (
    <div style={{ ...label, flex: 1, background: `color-mix(in srgb, ${ground} 92%, white)` }}>Video mit Face-Tracking</div>
  );
};
