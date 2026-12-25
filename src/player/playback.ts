import type { ReelDraft, Timeline } from "../schema/index.ts";
import { type Face, wrap } from "./text.ts";

export interface Position { scene: number; beat: number; p: number; ms: number; dur: number }

/** Every beat as { scene, beat, start, end }, in order. */
export function beatsOf(tl: Timeline) {
  const flat = tl.beatStarts.flatMap((beats, scene) => beats.map((start, beat) => ({ scene, beat, start })));
  return flat.map((b, i) => ({ ...b, end: flat[i + 1]?.start ?? tl.totalMs }));
}

/** The one mapping from time to picture. */
export function locate(tl: Timeline, t: number): Position {
  const all = beatsOf(tl);
  const b = all.findLast((x) => x.start <= t) ?? all[0]!;
  const dur = Math.max(1, b.end - b.start), ms = Math.min(dur, Math.max(0, t - b.start));
  return { scene: b.scene, beat: b.beat, ms, dur, p: ms / dur };
}

export const sceneSpans = (tl: Timeline) => tl.beatStarts.map((b, i) => ({ start: b[0]!, end: tl.beatStarts[i + 1]?.[0] ?? tl.totalMs }));

/** Split a sentence into screens of at most `max` lines, as even as possible. */
export function captionPages(say: string, width: number, size: number, face: Face, max = 3): string[][] {
  let { lines } = wrap(say, width, size, face);
  // Even lines read better than a last line with one word on it.
  for (let w = width * 0.96; lines.length > 1 && w > width * 0.6; w -= width * 0.04) {
    const tighter = wrap(say, w, size, face);
    if (tighter.broke || tighter.lines.length > lines.length) break;
    lines = tighter.lines;
  }
  const pages = Math.ceil(lines.length / max), per = Math.ceil(lines.length / pages);
  return Array.from({ length: pages }, (_, i) => lines.slice(i * per, (i + 1) * per)).filter((p) => p.length);
}

export const clockText = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
export const captionsOf = (r: Pick<ReelDraft, "scenes">) => r.scenes.flatMap((s) => s.beats.map((b) => b.say)).join(" ");
