import { expect, test } from "vitest";
import { lookFor } from "../../src/player/look.ts";
import { layoutArray, stripFrame, stripWidths } from "../../src/player/scenes/Array.tsx";
import { highlightRuns } from "../../src/player/scenes/Grid.tsx";
import type { SceneOf } from "../../src/schema/index.ts";

const looks = (["notebook", "poster", "nightboard"] as const).map((t) => lookFor(t, 0));
const beat = (order: string[], pointers: Record<string, number> = {}) => ({ say: "x", order, pointers, highlight: [], dim: [] });
const heap = {
  kind: "array", alt: "x", title: "x",
  items: ([["f6", 6], ["u2", 2], ["f4", 4], ["f8", 8], ["n4", 4], ["r2", 2], ["m8", 8]] as const).map(([id, size]) => ({ id, label: `${size}/0`, size })),
  beats: [beat(["f6", "u2", "f4", "f8"], { p: 1 }), beat(["n4", "r2", "u2", "f4", "f8"], { p: 1 }), beat(["n4", "m8", "f8"])],
} as SceneOf<"array">;

test.each(looks)("$id memory strip is contiguous, to scale and inside the stage", (look) => {
  const g = layoutArray(heap, 324, 380, look), w = stripWidths(heap, 324, look);
  expect(Math.max(...g.edges.map((e) => e.at(-1)!))).toBeCloseTo(324, 0);
  expect(w.f8! / w.f6!).toBeCloseTo(8 / 6, 1);
  expect(w.f8).toBe(w.m8);
  expect(g.tags[0]!.p!.x).toBeCloseTo(w.f6!);
  expect(g.tags[1]!.p!.x).toBeCloseTo(w.n4!);
});

test("a split opens inside the old block and a merge ends on the space it covers", () => {
  const g = layoutArray(heap, 324, 380, looks[0]!);
  const at = (b: number, k: number, id: string) => stripFrame(heap, g, b, k).find((x) => x.item.id === id)!;
  const old = at(0, 1, "f6");
  expect([at(1, 0, "n4").x0, at(1, 0, "r2").x1]).toEqual([old.x0, old.x1]);
  expect(at(1, 0, "n4").x1).toBeCloseTo(at(1, 0, "r2").x0);
  expect([at(2, 0, "m8").x0, at(2, 0, "m8").x1]).toEqual([at(1, 1, "r2").x0, at(1, 1, "f4").x1]);
  expect(at(2, 1, "r2").x0).toBeCloseTo(at(2, 1, "m8").x0);
  expect(stripFrame(heap, g, 1, 0.5).some((b) => b.hops)).toBe(false); // nothing changed place
});

test.each(looks)("$id pointer tags never touch", (look) => {
  const scene = { ...heap, items: Array.from({ length: 8 }, (_, i) => ({ id: `i${i}`, label: `${i}` })), beats: [beat(Array.from({ length: 8 }, (_, i) => `i${i}`), { header: 2, p: 3, next: 4, end: 4, last: 7 })] } as SceneOf<"array">;
  const tags = Object.values(layoutArray(scene, 324, 380, look).tags[0]!);
  for (const [i, a] of tags.entries()) for (const b of tags.slice(i + 1)) if (a.lane === b.lane) expect(Math.abs(a.x - b.x)).toBeGreaterThan((a.w + b.w) / 2);
  expect(new Set(tags.map((t) => t.lane)).size).toBeGreaterThan(1);
});

test("highlighted neighbours share one outline, in rows, columns and blocks", () => {
  const cell = (row: number, col?: number) => ({ row, col });
  expect(highlightRuns([cell(0, 0), cell(1, 0), cell(2, 0)], 4, 3)).toEqual([{ row: 0, col: 0, rows: 3, cols: 1 }]);
  expect(highlightRuns([cell(1, 1), cell(1, 2)], 4, 3)).toEqual([{ row: 1, col: 1, rows: 1, cols: 2 }]);
  expect(highlightRuns([cell(1), cell(2)], 4, 3)).toEqual([{ row: 1, col: 0, rows: 2, cols: 3 }]);
  expect(highlightRuns([cell(0, 0), cell(2, 2), cell(9, 9)], 4, 3)).toHaveLength(2);
});
