import archivo from "./fonts/archivo-latin-wdth-normal.woff2?url&inline";
import atkinson from "./fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2?url&inline";
import fira from "./fonts/fira-code-latin-wght-normal.woff2?url&inline";
import kalam from "./fonts/kalam-latin-700-normal.woff2?url&inline";

/** Labels are measured before they are drawn, so the fonts must be in place first. */
export async function loadFonts() {
  const faces = [
    new FontFace("Archivo", `url(${archivo})`, { weight: "100 900", stretch: "62% 125%" }),
    new FontFace("Atkinson", `url(${atkinson})`, { weight: "200 800" }),
    new FontFace("Fira Code", `url(${fira})`, { weight: "300 700" }),
    new FontFace("Kalam", `url(${kalam})`, { weight: "700" }),
  ];
  await Promise.all(faces.map(async (f) => { document.fonts.add(f); await f.load().catch(() => {}); }));
}
