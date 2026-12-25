export type Pt = readonly [number, number];
export interface Rect { x: number; y: number; w: number; h: number }
export type ShapeKind = "box" | "round" | "circle" | "diamond" | "cylinder";

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const uniq = <T,>(xs: T[]) => [...new Set(xs)];

/** Deterministic noise in -1..1, so a hand-drawn line looks the same on every frame. */
export function noise(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (((h ^= h >>> 16) >>> 0) / 4294967295) * 2 - 1;
  };
}

const f = (n: number) => Math.round(n * 10) / 10;
export const toPath = (pts: Pt[], closed = false) => pts.map(([x, y], i) => `${i ? "L" : "M"}${f(x)} ${f(y)}`).join("") + (closed ? "Z" : "");

/** Catmull-Rom through the points. */
export function smooth(pts: Pt[], closed = false): string {
  const n = pts.length;
  const at = (i: number) => (closed ? pts[(i + n) % n]! : pts[clamp(i, 0, n - 1)]!);
  let d = `M${f(pts[0]![0])} ${f(pts[0]![1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`;
  }
  return closed ? d + "Z" : d;
}

export const lengthOf = (pts: Pt[]) => pts.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]) : 0), 0);

/** The first `k` of a polyline, and where the pen is. */
export function partial(pts: Pt[], k: number): { pts: Pt[]; tip: Pt; angle: number } {
  let left = lengthOf(pts) * clamp(k);
  const done: Pt[] = [pts[0]!];
  let tip = pts[0]!, angle = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d < 0.01) continue;
    angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const k2 = Math.min(1, left / d);
    tip = [lerp(a[0], b[0], k2), lerp(a[1], b[1], k2)];
    done.push(tip);
    left -= d;
    if (left <= 0) break;
  }
  return { pts: done, tip, angle };
}

/** Resample to about `step` px and push points off the line a little. */
export function wobble(pts: Pt[], seed: string, amp = 1, step = 22): Pt[] {
  const r = noise(seed);
  const n = Math.max(2, Math.round(lengthOf(pts) / step));
  return Array.from({ length: n + 1 }, (_, i) => {
    const { tip, angle } = partial(pts, i / n);
    const off = i === 0 || i === n ? 0 : r() * amp;
    return [tip[0] - Math.sin(angle) * off, tip[1] + Math.cos(angle) * off] as Pt;
  });
}

export const line = (x1: number, y1: number, x2: number, y2: number): Pt[] => [[x1, y1], [x2, y2]];

export function ellipse(w: number, h: number, turns = 1, start = 0): Pt[] {
  const n = Math.round(28 * turns);
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = start + (i / n) * turns * Math.PI * 2;
    return [(Math.cos(a) * w) / 2, (Math.sin(a) * h) / 2] as Pt;
  });
}

/** Outline of a shape centred on 0,0. */
export function outline(kind: ShapeKind, w: number, h: number, r: number): Pt[] {
  const x = w / 2, y = h / 2;
  if (kind === "circle") return ellipse(w, h).slice(0, -1);
  if (kind === "diamond") return [[0, -y], [x, 0], [0, y], [-x, 0]];
  if (kind === "cylinder") {
    const e = Math.min(7, h / 6);
    const arc = (cy: number, from: number, to: number) =>
      Array.from({ length: 13 }, (_, i) => { const a = lerp(from, to, i / 12); return [Math.cos(a) * x, cy + Math.sin(a) * e] as Pt; });
    return [...arc(-y + e, Math.PI, 2 * Math.PI), ...arc(y - e, 0, Math.PI)];
  }
  const c = Math.min(kind === "round" ? y : r, x, y);
  if (c < 1) return [[-x, -y], [x, -y], [x, y], [-x, y]];
  const corner = (cx: number, cy: number, a0: number) =>
    Array.from({ length: 13 }, (_, i) => { const a = a0 + (i / 12) * (Math.PI / 2); return [cx + Math.cos(a) * c, cy + Math.sin(a) * c] as Pt; });
  return [...corner(-x + c, -y + c, Math.PI), ...corner(x - c, -y + c, 1.5 * Math.PI), ...corner(x - c, y - c, 0), ...corner(-x + c, y - c, Math.PI / 2)];
}

export const inside = ([x, y]: Pt, r: Rect, pad = 0) => x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;
export const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
export const union = (rects: Rect[]): Rect => {
  const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
};
