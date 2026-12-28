import React from "react";
import { Img } from "remotion";
import type { Preset } from "../lib/types";
import { font } from "./fonts";

export const Watermark: React.FC<{ preset: Preset; assetBase: string }> = ({ preset, assetBase }) => {
  const { watermarkText, watermarkImage, watermarkOpacity } = preset.brand;
  if (!watermarkText && !watermarkImage) return null;
  return (
    <div style={{ position: "absolute", top: 132, width: 1080, display: "flex", justifyContent: "center", opacity: watermarkOpacity }}>
      {watermarkImage ? (
        <Img src={assetBase + encodeURIComponent(watermarkImage)} style={{ height: 60, maxWidth: 420, objectFit: "contain" }} />
      ) : (
        <span style={{ fontFamily: `"${font(preset.captions.font).family}", sans-serif`, fontSize: 36, color: "#fff", textShadow: "0 2px 6px rgba(0,0,0,.6)" }}>
          {watermarkText}
        </span>
      )}
    </div>
  );
};
