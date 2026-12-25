/** Worst cases the schema allows: every limit reached at once. Used by the layout audit. */
import { z } from "zod";
import { CourseBundle, ReelDraft } from "../../src/schema/index.ts";

/** Words of mixed length up to n characters. */
const words = (n: number, from = 0) => {
  const list = ["scheduler", "waits", "for", "the", "allocator", "to", "release", "a", "page", "frame", "while", "memory", "is", "busy", "translating"];
  let s = "";
  for (let i = from; ; i++) { const w = list[i % list.length]!, next = s ? `${s} ${w}` : w; if (next.length > n) return s || w.slice(0, n); s = next; }
};
const say = words(220), alt = "Stress scene.", title = words(60);
const ids = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p}${i}`);

type SceneIn = z.input<typeof ReelDraft>["scenes"][number];
const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, label: words(22, i), sub: words(28, i + 3), shape: (["box", "round", "circle", "diamond", "cylinder"] as const)[i % 5]!, tone: (["a", "b", "c", "neutral"] as const)[i % 4]!, col: i % 3, row: Math.floor(i / 3) }));
export const stressScenes: Record<string, SceneIn> = {
  hook: { kind: "hook", alt, headline: words(70), sub: words(110), beats: [{ say }] },
  graph: { kind: "graph", alt, title, nodes, edges: [...Array.from({ length: 8 }, (_, i) => ({ id: `e${i}`, from: `n${i}`, to: `n${i + 3}`, label: words(20, i) })), { id: "f0", from: "n0", to: "n1", label: "next" }, { id: "f1", from: "n1", to: "n2" }, { id: "f2", from: "n9", to: "n2", dashed: true }, { id: "f3", from: "n3", to: "n0" }], beats: [{ say, show: [...ids(12, "n"), ...ids(8, "e"), ...ids(4, "f")], highlight: ["n4", "n7"], flow: ["e0", "e3"] }] },
  "graph-tall": { kind: "graph", alt, title, nodes: Array.from({ length: 12 }, (_, i) => ({ ...nodes[i]!, sub: undefined, shape: "box" as const, col: i % 2 ? 2 : 0, row: Math.floor(i / 2) })), edges: Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, from: `n${i}`, to: `n${i + 2}`, label: "then" })), beats: [{ say, show: [...ids(12, "n"), ...ids(10, "e")] }] },
  grid: { kind: "grid", alt, title, columns: Array.from({ length: 6 }, (_, i) => words(14, i)), rows: Array.from({ length: 9 }, (_, r) => ({ header: words(14, r), cells: Array.from({ length: 6 }, (_, c) => (c % 2 ? "0xFFFFFFFFFFFF" : words(14, r + c))) })), beats: [{ say, highlight: [{ row: 2 }, { row: 4, col: 1 }], set: [{ row: 5, col: 2, value: "0x7FFFFFFFFFFF" }] }] },
  array: { kind: "array", alt, title, items: Array.from({ length: 10 }, (_, i) => ({ id: `i${i}`, label: `${100000 + i}` })), beats: [{ say, order: ids(10, "i"), pointers: { low: 0, middle: 4, high: 9 } }, { say, order: ids(10, "i").reverse(), pointers: { low: 4, middle: 4, high: 4, pivotptr: 9 }, highlight: ["i4"], dim: ["i0", "i1"] }] },
  tags: { kind: "array", alt, title: "Neighbouring pointers", items: ids(8, "i").map((id, i) => ({ id, label: `${i * 7}` })), beats: [{ say, order: ids(8, "i"), pointers: { header: 2, p: 3, next: 4 } }, { say, order: ids(8, "i"), pointers: { header: 3, p: 3, next: 4, end: 7 } }] },
  strip: { kind: "array", alt, title, items: ids(10, "i").map((id, i) => ({ id, label: `${10 + i}/${i % 2}00`, size: i === 4 ? 64 : 1 + (i % 3) })), beats: [{ say, order: ids(9, "i"), pointers: { header: 0, footer: 1, payload: 2 }, highlight: ["i2", "i3", "i7"] }, { say, order: ["i0", "i4", "i2", "i9", "i8"], pointers: { header: 1, footer: 4 }, dim: ["i0"] }] },
  "grid-runs": { kind: "grid", alt, title: "Connected cells share one outline", columns: ["a", "b", "c", "d"], rows: ids(5, "r").map((header) => ({ header, cells: ["1", "2", "3", "4"] })), beats: [{ say, highlight: [{ row: 0, col: 0 }, { row: 1, col: 0 }, { row: 2, col: 0 }, { row: 3, col: 1 }, { row: 3, col: 2 }, { row: 3, col: 3 }, { row: 0, col: 2 }, { row: 0, col: 3 }, { row: 1, col: 2 }, { row: 1, col: 3 }] }] },
  containers: { kind: "containers", alt, title, containers: [{ id: "s", label: words(20), layout: "stack", capacity: 8 }, { id: "t", label: words(20, 3), layout: "stack", capacity: 6 }, { id: "q", label: words(20, 5), layout: "queue", capacity: 8 }, { id: "w", label: words(20, 7), layout: "set" }], items: Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, label: words(16, i), tone: (["a", "b", "c", "neutral"] as const)[i % 4]! })), beats: [{ say, place: { s: ids(5, "i"), t: ["i5", "i6"], q: ["i7", "i8", "i9"], w: ["i10", "i11"] }, highlight: ["i4"], vars: { "semaphore": "waiting", "free frames": "0" } }] },
  "four-queues": { kind: "containers", alt, title, containers: ids(4, "q").map((id, i) => ({ id, label: words(20, i), layout: "queue" as const, capacity: 3 })), items: Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, label: words(16, i) })), beats: [{ say, place: { q0: ["i0", "i1", "i2"], q1: ["i3", "i4", "i5"], q2: ["i6", "i7", "i8"], q3: ["i9", "i10", "i11"] } }] },
  timeline: { kind: "timeline", alt, title, tracks: Array.from({ length: 4 }, (_, i) => ({ id: `t${i}`, label: words(16, i) })), spans: Array.from({ length: 16 }, (_, i) => ({ id: `s${i}`, track: `t${i % 4}`, start: Math.floor(i / 4) * 25, end: Math.floor(i / 4) * 25 + (i % 3 ? 25 : 12), label: words(20, i), tone: (["a", "b", "c", "neutral"] as const)[i % 4]! })), arrows: [{ id: "a0", fromTrack: "t0", toTrack: "t1", at: 25, label: words(18) }, { id: "a1", fromTrack: "t3", toTrack: "t2", at: 50, label: "wake" }], beats: [{ say, until: 100, highlight: ["s5"] }] },
  code: { kind: "code", alt, title, language: "c", lines: Array.from({ length: 18 }, (_, i) => (i % 4 ? "  if (block->size >= need) { return block; }" : "static struct block *find_first_fit(size_t n) {".slice(0, 46))), beats: [{ say, highlight: [2, 3, 9, 10], vars: { "block->size": "0x7ffee4c0a8", need: "24" }, output: "first line of output\nsecond line of output\nthird line" }] },
  equation: { kind: "equation", alt, title, beats: Array.from({ length: 8 }, () => ({ say, latex: "\\sum_{i=1}^{n} \\left( x_i - \\frac{1}{n}\\sum_{j=1}^{n} x_j \\right)^2 = n \\sigma^2", note: words(60) })) },
  chart: { kind: "chart", alt, title, chart: "line", x: { label: words(24), min: 0, max: 70, ticks: Array.from({ length: 8 }, (_, i) => ({ at: i * 10, label: `${i}0 seconds`.slice(0, 10) })) }, y: { label: words(24, 2), min: 0, max: 100, ticks: Array.from({ length: 8 }, (_, i) => ({ at: i * 14, label: "1,000,000 k".slice(0, 10) })) }, series: Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, label: words(20, i), tone: (["a", "b", "c", "neutral"] as const)[i]!, points: Array.from({ length: 8 }, (_, x): [number, number] => [x * 10, 10 + ((x * 13 + i * 29) % 80)]) })), beats: [{ say, show: ids(4, "s"), marker: { x: 70, y: 90, label: words(20) } }] },
  bars: { kind: "chart", alt, title, chart: "bar", x: { label: "group", min: -0.5, max: 7.5, ticks: Array.from({ length: 8 }, (_, i) => ({ at: i, label: `case ${i}` })) }, y: { label: "ms", min: -20, max: 60, ticks: [{ at: -20, label: "-20" }, { at: 0, label: "0" }, { at: 60, label: "60" }] }, series: [0, 1, 2].map((s) => ({ id: `s${s}`, label: `run ${s}`, tone: (["a", "b", "c"] as const)[s]!, points: Array.from({ length: 8 }, (_, i): [number, number] => [i, ((i * 17 + s * 23) % 70) - 15]) })), beats: [{ say }] },
  compare: { kind: "compare", alt, title, left: words(20), right: words(20, 4), rows: Array.from({ length: 5 }, (_, i) => ({ aspect: words(20, i), left: words(48, i), right: words(48, i + 5) })), beats: [{ say, rowsShown: 5 }] },
  recap: { kind: "recap", alt, points: Array.from({ length: 4 }, (_, i) => words(80, i)), beats: [{ say, pointsShown: 4 }] },
};

const ev = [{ chunkId: "c", quote: "x" }];
/** The smallest valid course around some reels. */
export async function wrapReels(drafts: { id: string; title: string; scenes: SceneIn[] }[], timeline: (d: { scenes: SceneIn[] }) => { beatStarts: number[][]; totalMs: number }): Promise<CourseBundle> {
  const katex = (await import("katex")).default;
  const themes = ["notebook", "poster", "nightboard"] as const;
  return CourseBundle.parse({
    schemaVersion: 1, courseId: "stress", version: 1, title: words(100), builtAt: "2026-01-01T00:00:00Z",
    units: [{ id: "u", title: words(80), order: 0 }], objectives: [{ id: "o", unitId: "u", text: words(240), evidence: [], status: "missing" }],
    concepts: [{ id: "c", unitId: "u", objectiveIds: ["o"], title: words(70), summary: words(300), prerequisites: [], evidence: ev, difficulty: 1 }],
    reels: drafts.map((d, i) => ({
      ...d, conceptId: "c", role: "core", format: "explainer", claims: [{ text: "x", origin: "generated", evidence: [] }], deeper: { paragraphs: [words(700)], evidence: ev }, questionIds: [],
      theme: themes[i % 3]!, timeline: timeline(d),
      mathml: Object.fromEntries(d.scenes.flatMap((s, n) => (s.kind === "equation" ? [[n, s.beats.map((b) => katex.renderToString((b as { latex: string }).latex, { output: "mathml", displayMode: true }))]] : []))),
    })),
    questions: [], sources: [{ chunkId: "c", docTitle: "d", locator: "l" }], coverage: { objectives: 1, supported: 0, taught: 0, practiced: 0, missing: ["o"] },
  });
}

export const stressBundle = () => wrapReels(
  Object.entries(stressScenes).map(([id, scene]) => ({ id, title, scenes: [scene, { kind: "recap", alt, points: ["x"], beats: [{ say: "x", pointsShown: 1 }] }] })),
  ({ scenes }) => { const n = scenes[0]!.beats.length; return { beatStarts: [Array.from({ length: n }, (_, b) => b * 4000), [n * 4000]], totalMs: n * 4000 + 1000 }; },
);

/** Every lesson of the synthetic demo course, as the engine would build it without a voice. */
export async function demoBundle() {
  const { estimateTimeline } = await import("../../src/voice/timeline.ts");
  const files = import.meta.glob<{ reel: { id: string; title: string; scenes: SceneIn[] } }>("../../fixtures/demo/answers/lesson-*.json", { eager: true, import: "default" });
  return wrapReels(Object.values(files).map((f) => f.reel), (d) => estimateTimeline(d as Parameters<typeof estimateTimeline>[0]));
}
