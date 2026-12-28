import React from "react";
import { AbsoluteFill, Audio, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { Outro as Settings } from "../lib/types";
import { font } from "./fonts";

/** Lage der Logo-Teile im 2048er-Original: x, y, Breite, Höhe. */
const PARTS = {
  outline: [227, 192, 1594, 1664], ringR: [812, 274, 852, 921], ringL: [384, 440, 358, 755], ringB: [580, 1509, 888, 265],
  thinL: [499, 573, 228, 577], thinR: [1320, 573, 229, 579], thinB: [794, 1511, 459, 140], footL: [345, 1509, 200, 26], footR: [1504, 1510, 199, 25],
  top: [777, 424, 323, 378], right: [1015, 601, 411, 353], bottom: [778, 890, 426, 284], blade: [621, 538, 649, 505],
  l0: [303, 1240, 141, 224], l1: [431, 1240, 194, 224], l2: [639, 1240, 160, 224], l3: [817, 1238, 157, 227], l4: [996, 1239, 158, 226],
  l5: [1178, 1240, 137, 224], l6: [1333, 1240, 55, 224], l7: [1418, 1240, 156, 224], l8: [1590, 1239, 156, 226],
} as const;
type Name = keyof typeof PARTS;
const LETTERS = ["l0", "l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8"] as const;

const GROUND = "#0D0E17", PURPLE = "#8F43FF", LIGHT = "#B56AFF", WHITE = "#FFFFFF";
const SLOPE = -37.8; // Neigung der Klinge im Logo, in Grad
const RAD = (SLOPE * Math.PI) / 180;
const ALONG = [Math.cos(RAD), Math.sin(RAD)], ACROSS = [-Math.sin(RAD), Math.cos(RAD)]; // quer zeigt nach rechts unten
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const out = Easing.bezier(0.16, 1, 0.3, 1), into = Easing.bezier(0.7, 0, 0.84, 0);

/** Logo, Satz und Knopf bleiben frei von den Knöpfen rechts und den Texten unten bei TikTok und Shorts. */
const FIT = 0.76;

/** Zeitpunkte in Sekunden. Der Ton in public/sfx/outro.wav ist genau darauf gemischt. */
const HIT = 0.62, NAME = 0.8, BUTTON = 1.4, CLICK = 2.1;

export const Outro: React.FC<{ settings: Settings; still: React.ReactNode }> = ({ settings, still }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const run = (from: number, to: number, a: number, b: number, easing = out) => interpolate(t, [from, to], [a, b], { ...clamp, easing });
  const pop = (at: number, damping = 13, stiffness = 210) => spring({ frame: frame - at * fps, fps, config: { damping, stiffness, mass: 0.7 } });

  // ---- Logo ----
  const part = (name: Name, style: React.CSSProperties = {}) => {
    const [x, y, w, h] = PARTS[name];
    return <Img key={name} src={staticFile(`logo/${name}.webp`)} style={{ position: "absolute", left: x, top: y, width: w, height: h, ...style }} />;
  };
  const fly = (at: number, dx: number, dy: number, turn: number): React.CSSProperties => {
    const p = run(at, HIT, 1, 0, Easing.bezier(0.3, 0, 0.1, 1));
    return { transform: `translate(${(dx * p) / FIT}px, ${(dy * p) / FIT}px) rotate(${turn * p}deg) scale(${1 + p * 0.7})`, opacity: t < at ? 0 : 1 };
  };
  const ring = (at: number, dx: number, dy: number): React.CSSProperties => {
    const p = pop(at, 12, 170);
    return { transform: `translate(${(1 - p) * -dx}px, ${(1 - p) * -dy}px)`, opacity: run(at, at + 0.1, 0, 1) };
  };
  // Klinge saust von rechts oben herein und rastet beim Einschlag ein
  const strike = run(0.42, HIT, 1, 0, into);
  const settle = t > HIT ? Math.sin((t - HIT) * 42) * Math.exp(-(t - HIT) * 9) : 0;
  const shake = t > HIT ? Math.exp(-(t - HIT) * 11) * 22 : 0;
  const flash = t >= HIT ? run(HIT, HIT + 0.2, 1, 0) : 0;
  const lift = run(1.12, 1.44, 0, 1, Easing.bezier(0.65, 0, 0.15, 1));
  const size = interpolate(lift, [0, 1], [0.6, 0.52]) * (1 + run(1.6, 3.4, 0, 0.035, Easing.linear)) * (1 + flash * 0.05);
  const centerY = interpolate(lift, [0, 1], [930, 730]);
  const draw = run(HIT - 0.04, HIT + 0.42, 0, 181, Easing.bezier(0.4, 0, 0.2, 1));
  const outline = `conic-gradient(from 0deg at 50% 50%, #000 ${draw}deg, transparent ${draw}deg ${360 - draw}deg, #000 ${360 - draw}deg)`;
  const shine = run(2.55, 3.0, -60, 160, Easing.inOut(Easing.quad));
  const bladeSrc = `url(${staticFile("logo/blade.webp")})`;

  // ---- Schnitt durch das letzte Bild ----
  const gone = run(0.08, 0.5, 0, 1, Easing.bezier(0.6, 0, 0.3, 1));
  const half = (side: 1 | -1) => {
    const far = 3000;
    // Trapez auf einer Seite der Schnittlinie durch die Bildmitte
    const p = (a: number, c: number) => `${540 + ALONG[0] * a + ACROSS[0] * c}px ${960 + ALONG[1] * a + ACROSS[1] * c}px`;
    const move = gone * 1500 * side + (t > 0.05 ? 7 * side : 0);
    return (
      <AbsoluteFill key={side} style={{ transform: `translate(${ACROSS[0] * move + ALONG[0] * gone * 260 * side}px, ${ACROSS[1] * move + ALONG[1] * gone * 260 * side}px) rotate(${gone * 9 * side}deg)` }}>
        <AbsoluteFill style={{ clipPath: `polygon(${p(-far, 0)}, ${p(far, 0)}, ${p(far, far * side)}, ${p(-far, far * side)})` }}>{still}</AbsoluteFill>
        {t > 0.05 ? <div style={{ position: "absolute", left: 540 - far, top: 960 - 7, width: far * 2, height: 14, background: side === 1 ? PURPLE : WHITE, transform: `rotate(${SLOPE}deg) translateY(${side * 7}px)` }} /> : null}
      </AbsoluteFill>
    );
  };
  const slash = run(0, 0.2, -1900, 1900, Easing.bezier(0.45, 0, 0.55, 1));

  // ---- Knopf ----
  const face = font("Montserrat Black");
  const clicked = t >= CLICK;
  const press = clicked ? 1 - 0.1 * Math.exp(-(t - CLICK) * 16) * Math.cos((t - CLICK) * 30) : 1 - run(CLICK - 0.07, CLICK, 0, 0.1);
  const label = clicked ? settings.done : settings.button;
  const longest = Math.max(settings.button.length, settings.done.length, 1);
  const letter = Math.min(82, 610 / (longest * 0.78));
  const bell = clicked ? Math.sin((t - CLICK - 0.12) * 34) * 24 * Math.exp(-Math.max(0, t - CLICK - 0.12) * 4.2) * (t > CLICK + 0.12 ? 1 : 0) : 0;
  const hand = run(1.72, CLICK - 0.06, 1, 0, Easing.bezier(0.3, 0, 0.1, 1));
  const leave = run(CLICK + 0.35, CLICK + 0.75, 0, 1, into);
  const head = pop(BUTTON - 0.06, 16, 200);
  const lines = settings.headline.trim();

  return (
    <AbsoluteFill style={{ overflow: "hidden", background: GROUND }}>
      {settings.volume ? <Audio src={staticFile("sfx/outro.wav")} volume={settings.volume} /> : null}
      {/* Ruhiger Grund mit den Schrägen des Logos */}
      <AbsoluteFill style={{ opacity: run(0.15, 0.6, 0, 1) }}>
        {[-860, -500, 500, 860].map((c, i) => (
          <div key={c} style={{ position: "absolute", left: 540 - 1800, top: 960 - 60, width: 3600, height: i % 3 ? 90 : 190, background: PURPLE, opacity: 0.08,
            transform: `rotate(${SLOPE}deg) translate(${(i % 2 ? 1 : -1) * (run(0.15, 0.9, 2400, 0) + t * 26)}px, ${c}px)` }} />
        ))}
      </AbsoluteFill>

      <AbsoluteFill style={{ transform: `scale(${FIT})`, transformOrigin: "540px 850px" }}>
      <div style={{ position: "absolute", left: 540 - 1024 + Math.sin(t * 170) * shake, top: centerY - 1024 + Math.cos(t * 143) * shake, width: 2048, height: 2048, transform: `scale(${size})` }}>
        {t > HIT - 0.04 ? part("outline", { maskImage: outline, WebkitMaskImage: outline }) : null}
        {part("ringL", ring(HIT + 0.02, -200, -70))}
        {part("ringR", ring(HIT + 0.05, 220, -80))}
        {part("ringB", ring(HIT + 0.1, 0, 200))}
        {part("thinL", ring(HIT + 0.14, -120, 0))}
        {part("thinR", ring(HIT + 0.17, 120, 0))}
        {part("thinB", ring(HIT + 0.2, 0, 90))}
        {part("footL", { opacity: run(1.0, 1.1, 0, 1) })}
        {part("footR", { opacity: run(1.05, 1.15, 0, 1) })}
        {part("top", fly(0.18, -900, -900, -70))}
        {part("right", fly(0.23, 1300, 100, 80))}
        {part("bottom", fly(0.28, -300, 1300, 60))}
        {t >= 0.42 ? part("blade", { transform: `translate(${ALONG[0] * (strike * 2300 - settle * 26)}px, ${ALONG[1] * (strike * 2300 - settle * 26)}px) scale(${1 + strike * 1.1})` }) : null}
        {/* Aufblitzen beim Einschlag und später ein Lichtstreif über der Klinge */}
        {(flash > 0 ? (["top", "right", "bottom", "blade"] as const) : []).map((n) => {
          const [x, y, w, h] = PARTS[n];
          const mask = `url(${staticFile(`logo/${n}.webp`)})`;
          return <div key={n} style={{ position: "absolute", left: x, top: y, width: w, height: h, background: WHITE, opacity: flash, maskImage: mask, WebkitMaskImage: mask, maskSize: "100% 100%", WebkitMaskSize: "100% 100%" }} />;
        })}
        {t > 2.55 && t < 3 ? (
          <div style={{ position: "absolute", left: PARTS.blade[0], top: PARTS.blade[1], width: PARTS.blade[2], height: PARTS.blade[3], maskImage: bladeSrc, WebkitMaskImage: bladeSrc, maskSize: "100% 100%", WebkitMaskSize: "100% 100%",
            background: `linear-gradient(100deg, transparent ${shine - 22}%, rgba(255,255,255,.9) ${shine}%, transparent ${shine + 22}%)` }} />
        ) : null}
        {LETTERS.map((n, i) => {
          const p = pop(NAME + i * 0.035, 14, 230);
          return part(n, { transform: `translateY(${(1 - p) * 190}px) scaleY(${0.6 + p * 0.4})`, opacity: run(NAME + i * 0.035, NAME + i * 0.035 + 0.06, 0, 1) });
        })}
      </div>

      {/* Splitter fliegen beim Einschlag und beim Klick */}
      {[{ at: HIT, x: 540, y: 890, n: 14, r: 760 }, { at: CLICK, x: 540, y: 1451, n: 12, r: 520 }].map(({ at, x, y, n, r }) =>
        t >= at && t < at + 0.6 ? Array.from({ length: n }, (_, i) => {
          const angle = (i / n) * Math.PI * 2 + (i % 3) * 0.2, far = run(at, at + 0.6, at === HIT ? 120 : 200, r * (0.7 + (i % 4) * 0.12)), s = 34 + (i % 3) * 16;
          return <div key={`${at}-${i}`} style={{ position: "absolute", left: x + Math.cos(angle) * far - s / 2, top: y + Math.sin(angle) * far * (at === HIT ? 1 : 0.62) - s / 2, width: s, height: s, background: [PURPLE, LIGHT, at === HIT ? WHITE : PURPLE][i % 3],
            clipPath: "polygon(0 22%, 100% 50%, 0 78%)", transform: `rotate(${(angle * 180) / Math.PI}deg) scale(${run(at + 0.15, at + 0.6, 1, 0, Easing.in(Easing.quad))})` }} />;
        }) : null)}

      {lines ? (
        <div style={{ position: "absolute", left: 90, width: 900, top: 1256, textAlign: "center", fontFamily: `"${face.family}", sans-serif`, fontSize: Math.min(70, 1420 / Math.max(12, lines.length)), lineHeight: 1.1, color: WHITE, opacity: run(BUTTON - 0.06, BUTTON + 0.06, 0, 1), transform: `translateY(${(1 - head) * 60}px)` }}>{lines}</div>
      ) : null}
      {t >= BUTTON ? (
        <div style={{ position: "absolute", left: 540 - 380, top: 1372, width: 760, height: 158, display: "flex", justifyContent: "center", transform: `scale(${(0.3 + pop(BUTTON, 11, 230) * 0.7) * press * (clicked ? 1 : 1 + Math.sin((t - BUTTON) * 9) * 0.012)})` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 26, padding: "0 48px", borderRadius: 26, background: clicked ? WHITE : PURPLE, color: clicked ? "#5A22B0" : WHITE, fontFamily: `"${face.family}", sans-serif`, fontSize: letter, whiteSpace: "nowrap" }}>
            {clicked ? (
              <svg width="66" height="72" viewBox="0 0 24 26" style={{ transform: `rotate(${bell}deg)`, transformOrigin: "50% 8%", flexShrink: 0 }}>
                <path d="M12 1.5c1 0 1.8.8 1.8 1.8v.5c3.1.8 5.2 3.5 5.2 6.9v5l2.3 3.3c.4.6 0 1.5-.8 1.5h-17c-.8 0-1.2-.9-.8-1.5L5 15.700v-5c0-3.400 2.100-6.100 5.200-6.900v-.5c0-1 .8-1.800 1.800-1.800z" fill={PURPLE} />
                <path d="M9 22h6a3 3 0 0 1-6 0z" fill={PURPLE} />
              </svg>
            ) : null}
            {label}
          </div>
        </div>
      ) : null}
      {t > 1.72 && leave < 1 ? (
        <svg width="150" height="180" viewBox="0 0 20 24" style={{ position: "absolute", left: 752 + hand * 420 + leave * 460, top: 1484 + hand * 560 + leave * 620, transform: `scale(${t > CLICK - 0.07 && t < CLICK + 0.1 ? 0.86 : 1})`, transformOrigin: "10% 5%" }}>
          <path d="M2 1.500 17.500 12.500 10.600 13.700 14.300 20.900 11 22.500 7.400 15.200 2.600 19.900z" fill={WHITE} stroke={GROUND} strokeWidth="1.600" strokeLinejoin="round" />
        </svg>
      ) : null}

      </AbsoluteFill>

      {t <= 0.05 ? <AbsoluteFill>{still}</AbsoluteFill> : gone < 1 ? [half(-1), half(1)] : null}
      {t < 0.2 ? (
        <div style={{ position: "absolute", left: 540 - 324 * 2.6, top: 960 - 252 * 2.6, width: 649 * 2.6, height: 505 * 2.6, background: `${bladeSrc} 0 0 / 100% 100%`, transform: `translate(${ALONG[0] * slash}px, ${ALONG[1] * slash}px)` }} />
      ) : null}
    </AbsoluteFill>
  );
};
