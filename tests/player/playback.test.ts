import { expect, test } from "vitest";
import { lookFor } from "../../src/player/look.ts";
import { beatsOf, captionPages, locate } from "../../src/player/playback.ts";
import { MIN_TEXT, clip, fit, wrap } from "../../src/player/text.ts";

const tl = { beatStarts: [[0, 1000], [2500, 4000, 6000]], totalMs: 7000 };
const face = lookFor("notebook", 0).body;

test("a time maps to one scene, beat and progress", () => {
  expect(locate(tl, 0)).toMatchObject({ scene: 0, beat: 0, p: 0 });
  expect(locate(tl, 999)).toMatchObject({ scene: 0, beat: 0 });
  expect(locate(tl, 1000)).toMatchObject({ scene: 0, beat: 1, ms: 0, dur: 1500 });
  expect(locate(tl, 5000)).toMatchObject({ scene: 1, beat: 1, p: 0.5 });
  expect(locate(tl, 7000)).toMatchObject({ scene: 1, beat: 2, p: 1 });
  expect(beatsOf(tl).map((b) => b.end)).toEqual([1000, 2500, 4000, 6000, 7000]);
});

test("captions keep every word and never exceed three lines", () => {
  const say = "Each call gets a frame of its own, and the frame goes away when the call returns, which is why a pointer to a local is a trap for anyone who keeps it around. ".repeat(2).trim();
  const pages = captionPages(say, 300, 17, face);
  expect(pages.flat().join(" ")).toBe(say);
  expect(Math.max(...pages.map((p) => p.length))).toBeLessThanOrEqual(3);
});

test("text never goes below the smallest readable size, and says when it had to be cut", () => {
  const f = fit("a rather long label for a very small box", { w: 40, h: 14, max: 17, face });
  expect(f.size).toBeGreaterThanOrEqual(MIN_TEXT);
  expect(f.over).toBe(true);
  expect(clip(f, 14)!.lines.at(-1)).toMatch(/\u2026$/);
  expect(wrap("supercalifragilistic", 40, 12, face)).toMatchObject({ broke: true });
});
