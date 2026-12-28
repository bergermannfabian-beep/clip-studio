import { continueRender, delayRender, staticFile } from "remotion";

export const FONTS: Record<string, { file: string; family: string; width: number }> = {
  "Montserrat Black": { file: "montserrat-latin-900-normal.woff2", family: "CS Montserrat", width: 0.7 },
  Anton: { file: "anton-latin-400-normal.woff2", family: "CS Anton", width: 0.46 },
  "Archivo Black": { file: "archivo-black-latin-400-normal.woff2", family: "CS Archivo Black", width: 0.68 },
  "Poppins ExtraBold": { file: "poppins-latin-800-normal.woff2", family: "CS Poppins", width: 0.66 },
};

let loading = false;
/** Lädt die Schriften einmalig und hält den Render an, bis sie bereit sind. */
export function loadFonts(): void {
  if (loading || typeof document === "undefined") return;
  loading = true;
  const handle = delayRender("Schriften laden");
  Promise.all(
    Object.values(FONTS).map(async ({ file, family }) => {
      const face = new FontFace(family, `url(${staticFile(`fonts/${file}`)}) format("woff2")`);
      document.fonts.add(await face.load());
    }),
  )
    .catch((error) => console.error("Schrift konnte nicht geladen werden", error))
    .finally(() => continueRender(handle));
}

export const font = (name: string) => FONTS[name] ?? FONTS["Montserrat Black"];
