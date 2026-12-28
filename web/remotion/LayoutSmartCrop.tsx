import React from "react";
import type { Clip, Preset, Rect } from "../lib/types";
import { viewOf, type Timeline } from "./timeline";
import { VideoRegion } from "./VideoRegion";

/** Mitte des Ausschnitts zum Zeitpunkt t: weich zwischen Punkten, hart bei Sprecherwechsel. */
export function cropCenter(track: Clip["cropTrack"], t: number): number {
  if (!track.length) return 0.5;
  let i = track.findIndex((p) => p.t > t);
  if (i === 0) return track[0].x;
  if (i < 0) i = track.length;
  const a = track[i - 1];
  const b = track[i];
  if (!b || b.cut) return a.x;
  return a.x + ((b.x - a.x) * (t - a.t)) / (b.t - a.t);
}

export const LayoutSmartCrop: React.FC<{ clip: Clip; preset: Preset; src: string; timeline: Timeline; muted?: boolean }> = ({ clip, preset, src, timeline, muted }) => {
  const w = Math.min(1, (9 / 16) / (clip.width / clip.height));
  const rectAt = (t: number): Rect => ({ x: cropCenter(clip.cropTrack, t) - w / 2, y: 0, w, h: 1 });
  return <VideoRegion clip={clip} src={src} timeline={timeline} width={1080} height={1920} muted={muted} rectAt={rectAt} zoom={preset.pacing.zoomFactor} view={viewOf(clip, preset, "full")} />;
};
