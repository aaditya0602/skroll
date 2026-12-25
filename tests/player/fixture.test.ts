import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { CourseBundle } from "../../src/schema/index.ts";

const raw = JSON.parse(readFileSync(new URL("../../fixtures/gallery/course.json", import.meta.url), "utf8"));

test("the gallery course is valid and uses everything the player can show", () => {
  const b = CourseBundle.parse(raw);
  const kinds = new Set(b.reels.flatMap((r) => r.scenes.map((s) => s.kind)));
  expect([...kinds].sort()).toEqual(["array", "chart", "code", "compare", "containers", "equation", "graph", "grid", "hook", "recap", "timeline"]);
  expect(new Set(b.questions.map((q) => q.type)).size).toBe(7);
  expect(new Set(b.reels.flatMap((r) => (r.sim ? [r.sim.engine] : []))).size).toBe(5);
  expect(new Set(b.reels.map((r) => r.theme)).size).toBe(3);
  for (const r of b.reels) r.scenes.forEach((s, i) => { if (s.kind === "equation") expect(r.mathml[String(i)]).toHaveLength(s.beats.length); });
});
