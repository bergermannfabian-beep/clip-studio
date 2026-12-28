import React from "react";
import { OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import type { Clip, Rect, View } from "../lib/types";
import { PLAIN, placeImage, type Timeline } from "./timeline";

const Piece: React.FC<{
  clip: Clip; src: string; source: number; frames: number; muted: boolean; width: number; height: number;
  view: View; rectAt: (mediaSec: number) => Rect;
}> = ({ clip, src, source, frames, muted, width, height, view, rectAt }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const at = (source + Math.min(frames - 1, Math.max(0, frame))) / fps;
  const { left, top, width: w, height: h } = placeImage(clip, rectAt(at), width, height, view);
  return (
    <OffthreadVideo
      src={src}
      trimBefore={source}
      muted={muted}
      pauseWhenBuffering
      // Kurze Blende gegen Knacksen an den Schnitten
      volume={(f) => Math.max(0, Math.min(1, (f + 1) / 2, (frames - f) / 2))}
      style={{ position: "absolute", left, top, width: w, height: h, maxWidth: "none" }}
    />
  );
};

/** Zeigt einen Bildausschnitt des Originals formatfüllend und spielt dabei die Schnittliste ab. */
export const VideoRegion: React.FC<{
  clip: Clip; src: string; timeline: Timeline; width: number; height: number; muted?: boolean; zoom?: number; view?: View;
  rectAt: (mediaSec: number) => Rect;
}> = ({ clip, src, timeline, width, height, muted = false, zoom = 1, view = PLAIN, rectAt }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const zoomed = timeline.zoomIn.some((z) => frame >= z.from && frame < z.to);
  // Kleiner als das Feld: Dahinter läuft dasselbe Bild unscharf, statt schwarzer Balken
  const { fills } = placeImage(clip, rectAt(0), width, height, view);
  const pieces = (back: boolean) => timeline.segments.map((s) => (
    <Sequence key={`${s.from}-${s.source}`} from={s.from} durationInFrames={s.frames} premountFor={fps} layout="absolute-fill">
      <Piece {...{ clip, src, width, height, rectAt }} muted={muted || back} view={back ? PLAIN : view} source={s.source} frames={s.frames} />
    </Sequence>
  ));
  return (
    <div style={{ position: "relative", width, height, overflow: "hidden", background: "#000" }}>
      <div style={{ position: "absolute", inset: 0, transform: `scale(${zoomed ? zoom : 1})`, transformOrigin: "50% 42%" }}>
        {fills ? null : <div style={{ position: "absolute", inset: 0, filter: "blur(36px) brightness(.6)", transform: "scale(1.12)" }}>{pieces(true)}</div>}
        {pieces(false)}
      </div>
    </div>
  );
};
