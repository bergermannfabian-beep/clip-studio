import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Preset } from "../lib/types";
import { font } from "./fonts";

export const HookBanner: React.FC<{ text: string; preset: Preset; split: boolean }> = ({ text, preset, split }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const end = preset.hook.seconds * fps;
  if (!preset.hook.enabled || !text.trim() || frame >= end) return null;
  const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  // Startet fast fertig, damit schon das erste Bild (Vorschaubild im Feed) den Hook zeigt
  const enter = spring({ frame: frame + 3, fps, config: { damping: 14, stiffness: 190, mass: 0.7 } });
  const leave = interpolate(frame, [end - fps * 0.22, end], [0, 1], clamp);
  const face = font(preset.captions.font);
  const longest = Math.max(...text.split(/\s+/).map((w) => w.length));
  const size = Math.min(text.length > 34 ? 56 : 66, 700 / (longest * face.width));
  // Split-Screen: auf der Trennlinie, damit das Gesicht frei bleibt. Sonst oben über dem Kopf.
  const place: React.CSSProperties = split ? { top: 1920 * preset.layout.faceShare, transform: "translateY(-50%)" } : { top: 210 };
  return (
    <div style={{ position: "absolute", left: 120, width: 840, display: "flex", justifyContent: "center", ...place }}>
      <div
        style={{
          fontFamily: `"${face.family}", sans-serif`, fontSize: size, lineHeight: 1.12, textAlign: "center", textWrap: "balance",
          color: preset.brand.ground, background: preset.brand.primary, padding: "22px 36px 24px", borderRadius: 18,
          borderBottom: `10px solid ${preset.brand.accent}`, boxShadow: "0 14px 34px rgba(0,0,0,.35)",
          transform: `translateY(${-leave * 60}px) scale(${0.8 + enter * 0.2})`, opacity: Math.min(1, enter * 1.6) * (1 - leave),
        }}
      >
        {text}
      </div>
    </div>
  );
};
