/** Text measuring and fitting, so diagrams can promise that no label is clipped or below 11px. */
export interface Face {
  family: string;
  weight: number;
  stretch?: "condensed";
  /** Average glyph width in em, used where there is no canvas (tests). */
  em: number;
}
export interface Fit {
  size: number;
  lines: string[];
  /** A word had to be split. */
  broke?: boolean;
  /** Even the smallest size is taller than the box. */
  over?: boolean;
  /** Set when the text only fits in the narrow face. */
  face?: Face;
}
/** Used where a label cannot fit in the theme's own face at a readable size. */
export const NARROW: Face = { family: "Archivo", weight: 620, stretch: "condensed", em: 0.42 };

export const MIN_TEXT = 11;
let ctx: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();

export const cssFont = (f: Face, size: number) =>
  `${f.weight} ${f.stretch ?? "normal"} ${size}px "${f.family}", ${f.family === "Fira Code" ? "monospace" : "sans-serif"}`;

export function measure(s: string, size: number, face: Face): number {
  ctx ??= typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!ctx) return s.length * size * face.em;
  const key = `${face.family}|${face.weight}|${face.stretch ?? ""}|${s}`;
  let w = widths.get(key);
  if (w === undefined) {
    ctx.font = cssFont(face, 100);
    widths.set(key, (w = ctx.measureText(s).width));
  }
  return (w * size) / 100;
}

export function wrap(s: string, width: number, size: number, face: Face): { lines: string[]; broke: boolean } {
  const lines: string[] = [];
  let line = "", broke = false;
  for (let word of s.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next, size, face) <= width) { line = next; continue; }
    if (line) lines.push(line);
    while (measure(word, size, face) > width && word.length > 1) {
      let n = word.length - 1;
      while (n > 1 && measure(word.slice(0, n), size, face) > width) n--;
      lines.push(word.slice(0, n));
      word = word.slice(n);
      broke = true;
    }
    line = word;
  }
  if (line || !lines.length) lines.push(line);
  return { lines, broke };
}

const fits = new Map<string, Fit>();
interface FitBox { w: number; h?: number; max: number; min?: number; face: Face; lines?: number; lh?: number; balance?: boolean }
/** Largest size that fits the box. Splits a word only when nothing else works. */
export function fit(s: string, o: FitBox): Fit {
  const own = fitIn(s, o);
  if (!own.broke && !own.over) return own;
  const slim = fitIn(s, { ...o, max: Math.min(o.max, 14), min: MIN_TEXT, face: NARROW });
  const cost = (f: Fit) => (f.over ? 2 : 0) + (f.broke ? 1 : 0);
  return cost(slim) < cost(own) || (own.over && slim.lines.length < own.lines.length) ? { ...slim, face: NARROW } : own;
}
function fitIn(s: string, o: FitBox): Fit {
  const { w, h = Infinity, max, min = MIN_TEXT, face, lines: maxLines = 99, lh = 1.18, balance } = o;
  const key = [s, Math.round(w), h === Infinity ? "" : Math.round(h), max, min, face.family, face.weight, face.stretch, maxLines, lh, balance].join("|");
  const hit = fits.get(key);
  if (hit) return hit;
  let best: Fit | undefined, last: Fit | undefined;
  for (let size = max; ; size = Math.max(min, size - 0.5)) {
    const { lines, broke } = wrap(s, w, size, face);
    last = { size, lines, broke };
    if (lines.length <= maxLines && lines.length * size * lh <= h + 1) {
      best = last;
      if (!broke) break;
    }
    if (size <= min) break;
  }
  let result: Fit = best ?? { ...last!, over: true };
  if (balance && result.lines.length > 1) {
    for (let bw = w * 0.96; bw > w * 0.4; bw -= w * 0.04) {
      const { lines, broke } = wrap(s, bw, result.size, face);
      if (broke || lines.length > result.lines.length) break;
      result = { size: result.size, lines };
    }
  }
  fits.set(key, result);
  return result;
}

/** Keeps only the lines that fit in `h`, marking the cut. Null when not even one does. */
export function clip(f: Fit, h: number, lh = 1.18): Fit | null {
  const n = Math.floor((h + 2) / (f.size * lh));
  if (n >= f.lines.length) return f;
  if (n < 1) return null;
  return { ...f, lines: f.lines.slice(0, n).map((l, i) => (i === n - 1 ? `${l.replace(/\W+$/, "")}\u2026` : l)) };
}
