import React from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Point, Preset } from "../lib/types";
import { font } from "./fonts";
import type { CaptionPage } from "./timeline";

export const MAX_WIDTH = 800; // lässt rechts Platz für die Buttons von TikTok und Shorts

export const WordByWordCaptions: React.FC<{ pages: CaptionPage[]; preset: Preset; at: Point; split: boolean }> = ({ pages, preset, at, split }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const style = preset.captions;
  const page = pages.find((p) => frame >= p.from && frame < p.to);
  if (!style.enabled || !page) return null;
  // Liegt der Text auf dem Hook-Banner, rückt er darunter, solange es zu sehen ist
  const hook = preset.hook.enabled && frame < preset.hook.seconds * fps;
  const banner = split ? 1920 * preset.layout.faceShare : 290;
  const top = hook && Math.abs(1920 * at.y - banner) < 150 ? banner + 150 : 1920 * at.y;
  const face = font(style.font);
  const longest = Math.max(...page.words.map((w) => w.text.length));
  const size = Math.min(style.size, MAX_WIDTH / (longest * face.width * (style.uppercase ? 1.12 : 1)));
  const active = page.words.findLastIndex((w) => frame >= w.from - 0.5);
  return (
    <div
      style={{
        position: "absolute", left: 1080 * at.x - MAX_WIDTH / 2, top, transform: "translateY(-50%)", width: MAX_WIDTH,
        display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "baseline",
        columnGap: size * 0.36, rowGap: size * 0.02, fontFamily: `"${face.family}", sans-serif`, fontSize: size, lineHeight: 1.12,
        textTransform: style.uppercase ? "uppercase" : "none",
      }}
    >
      {page.words.map((word, i) => {
        const on = i === active;
        const pop = on && style.pop ? spring({ frame: frame - word.from, fps, config: { damping: 11, stiffness: 260, mass: 0.5 } }) : 1;
        const scale = on && style.pop ? 0.9 + pop * 0.16 : 1;
        return (
          <span
            key={i}
            style={{
              color: on ? style.activeColor : style.color, WebkitTextStroke: `${style.outline * 2}px ${style.outlineColor}`,
              paintOrder: "stroke fill", strokeLinejoin: "round", display: "inline-block", transform: `scale(${scale})`,
              textShadow: `0 ${size * 0.05}px ${size * 0.12}px rgba(0,0,0,.35)`, whiteSpace: "nowrap",
            }}
          >
            {word.text}
          </span>
        );
      })}
    </div>
  );
};
