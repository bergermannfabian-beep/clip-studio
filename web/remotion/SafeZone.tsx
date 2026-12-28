import React from "react";

/** Ungefähre Bereiche, die TikTok und YouTube Shorts mit eigenen Elementen überdecken. */
const AREAS = [
  { label: "Suche, Tabs", left: 0, top: 0, width: 1080, height: 125 },
  { label: "Buttons", left: 940, top: 780, width: 140, height: 780 },
  { label: "Titel, Beschreibung, Musik", left: 0, top: 1560, width: 1080, height: 360 },
];

export const SafeZone: React.FC = () => (
  <>
    {AREAS.map((a) => (
      <div
        key={a.label}
        style={{
          position: "absolute", left: a.left, top: a.top, width: a.width, height: a.height, display: "grid", placeItems: "center",
          background: "repeating-linear-gradient(45deg, rgba(255,138,112,.34) 0 18px, rgba(255,138,112,.2) 18px 36px)",
          color: "#fff", font: "600 30px sans-serif", textAlign: "center", textShadow: "0 2px 6px #000",
        }}
      >
        <span style={a.width < 200 ? { writingMode: "vertical-rl" } : undefined}>{a.label}</span>
      </div>
    ))}
  </>
);
