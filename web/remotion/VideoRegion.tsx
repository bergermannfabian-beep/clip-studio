import React from "react";
import { OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import type { Clip, Rect } from "../lib/types";
import type { Timeline } from "./timeline";

const cover = (clip: Clip, rect: Rect, width: number, height: number): React.CSSProperties => {
  const scale = Math.max(width / (rect.w * clip.width), height / (rect.h * clip.height));
  const w = clip.width * scale;
  const h = clip.height * scale;
  const clamp = (v: number, min: number) => Math.min(0, Math.max(min, v));
  return {
    position: "absolute", width: w, height: h, maxWidth: "none",
    left: clamp(width / 2 - (rect.x + rect.w / 2) * w, width - w),
    top: clamp(height / 2 - (rect.y + rect.h / 2) * h, height - h),
  };
};

const Piece: React.FC<{
  clip: Clip; src: string; source: number; frames: number; muted: boolean; width: number; height: number;
  rectAt: (mediaSec: number) => Rect;
}> = ({ clip, src, source, frames, muted, width, height, rectAt }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const at = (source + Math.min(frames - 1, Math.max(0, frame))) / fps;
  return (
    <OffthreadVideo
      src={src}
      trimBefore={source}
      muted={muted}
      pauseWhenBuffering
      // Kurze Blende gegen Knacksen an den Schnitten
      volume={(f) => Math.max(0, Math.min(1, (f + 1) / 2, (frames - f) / 2))}
      style={cover(clip, rectAt(at), width, height)}
    />
  );
};

/** Zeigt einen Bildausschnitt des Originals formatfüllend und spielt dabei die Schnittliste ab. */
export const VideoRegion: React.FC<{
  clip: Clip; src: string; timeline: Timeline; width: number; height: number; muted?: boolean; zoom?: number;
  rectAt: (mediaSec: number) => Rect;
}> = ({ clip, src, timeline, width, height, muted = false, zoom = 1, rectAt }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const zoomed = timeline.zoomIn.some((z) => frame >= z.from && frame < z.to);
  return (
    <div style={{ position: "relative", width, height, overflow: "hidden", background: "#000" }}>
      <div style={{ position: "absolute", inset: 0, transform: `scale(${zoomed ? zoom : 1})`, transformOrigin: "50% 42%" }}>
        {timeline.segments.map((s) => (
          <Sequence key={`${s.from}-${s.source}`} from={s.from} durationInFrames={s.frames} premountFor={fps} layout="absolute-fill">
            <Piece {...{ clip, src, muted, width, height, rectAt }} source={s.source} frames={s.frames} />
          </Sequence>
        ))}
      </div>
    </div>
  );
};
