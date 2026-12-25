import type { ReelDraft, Timeline } from "../schema/index.ts";

export const PAUSE_MS = { beat: 250, scene: 500, tail: 600 };
const CHARS_PER_SECOND = 14;
const MIN_BEAT_MS = 1800;

/**
 * Place every beat on one clock. `lengths[scene][beat]` is speech length in ticks
 * (samples or ms, `perSecond` of them to a second); `starts` and `total` are in the same ticks.
 */
export function layout(lengths: number[][], perSecond: number): { starts: number[][]; total: number } {
  const ticks = (ms: number) => Math.round((ms * perSecond) / 1000);
  let at = 0;
  const starts = lengths.map((scene, s) =>
    scene.map((length, b) => {
      const start = at;
      const last = b === scene.length - 1;
      at += length + ticks(!last ? PAUSE_MS.beat : s === lengths.length - 1 ? PAUSE_MS.tail : PAUSE_MS.scene);
      return start;
    }),
  );
  return { starts, total: at };
}

export function toTimeline({ starts, total }: ReturnType<typeof layout>, perSecond: number): Timeline {
  const ms = (t: number) => Math.round((t * 1000) / perSecond);
  return { beatStarts: starts.map((s) => s.map(ms)), totalMs: ms(total) };
}

export function estimateTimeline(reel: ReelDraft): Timeline {
  const lengths = reel.scenes.map((s) => s.beats.map((b) => Math.max(MIN_BEAT_MS, Math.round((b.say.length * 1000) / CHARS_PER_SECOND))));
  return toTimeline(layout(lengths, 1000), 1000);
}
