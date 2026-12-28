"use client";
import { Player, type PlayerRef } from "@remotion/player";
import { useMemo, type RefObject } from "react";
import type { Clip, Preset, StudioProps } from "../lib/types";
import { ClipComposition } from "../remotion/ClipComposition";
import { totalFrames } from "../remotion/timeline";

export default function Preview({ clip, preset, safeZone, playerRef }: {
  clip: Clip | null; preset: Preset; safeZone: boolean; playerRef?: RefObject<PlayerRef | null>;
}) {
  const fps = preset.export.fps;
  const frames = useMemo(() => totalFrames(clip, preset, fps), [clip, preset, fps]);
  const props = useMemo<StudioProps>(() => ({ clip, preset, safeZone, mediaBase: "/api/media/", assetBase: "/api/assets/" }), [clip, preset, safeZone]);
  return (
    <Player
      ref={playerRef}
      component={ClipComposition}
      inputProps={props}
      durationInFrames={frames}
      fps={fps}
      compositionWidth={1080}
      compositionHeight={1920}
      controls
      loop
      acknowledgeRemotionLicense
      style={{ width: "100%", aspectRatio: "9 / 16", borderRadius: 14, overflow: "hidden" }}
    />
  );
}
