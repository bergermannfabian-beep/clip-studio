import React from "react";
import type { Clip, Preset } from "../lib/types";
import { defaultGameRect, viewOf, type Timeline } from "./timeline";
import { VideoRegion } from "./VideoRegion";

/** Facecam oben, Gameplay unten. Der Ton kommt nur aus dem Gameplay-Feld (es ist dieselbe Datei). */
export const LayoutSplitScreen: React.FC<{ clip: Clip; preset: Preset; src: string; timeline: Timeline; muted?: boolean }> = ({ clip, preset, src, timeline, muted }) => {
  const faceHeight = Math.round(1920 * preset.layout.faceShare);
  const face = clip.faceRect!;
  const game = clip.gameRect ?? defaultGameRect(clip, preset);
  return (
    <>
      <VideoRegion clip={clip} src={src} timeline={timeline} width={1080} height={faceHeight} muted rectAt={() => face} zoom={preset.pacing.zoomFactor} view={viewOf(clip, preset, "face")} />
      <VideoRegion clip={clip} src={src} timeline={timeline} width={1080} height={1920 - faceHeight} muted={muted} view={viewOf(clip, preset, "game")} rectAt={() => game} />
      <div style={{ position: "absolute", top: faceHeight - 3, left: 0, width: 1080, height: 6, background: preset.brand.primary }} />
    </>
  );
};
