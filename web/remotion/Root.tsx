import React from "react";
import { Composition } from "remotion";
import book from "../../config/style-preset.json";
import type { Preset, StudioProps } from "../lib/types";
import { ClipComposition, SAMPLE_FRAMES } from "./ClipComposition";
import { buildTimeline } from "./timeline";

const defaults: StudioProps = { clip: null, preset: book.presets[0] as Preset, mediaBase: "", assetBase: "", safeZone: false };

export const Root: React.FC = () => (
  <Composition
    id="Clip"
    component={ClipComposition}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={SAMPLE_FRAMES}
    defaultProps={defaults}
    calculateMetadata={({ props }) => {
      const fps = props.preset.export.fps;
      return { fps, durationInFrames: props.clip ? buildTimeline(props.clip, props.preset, fps).frames : fps * 6 };
    }}
  />
);
