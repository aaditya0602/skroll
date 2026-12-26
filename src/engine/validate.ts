/** Checks on model output. Every message says where the problem is and what would fix it. */
import katex from "katex";
import type { z } from "zod";
import {
  DIAGRAM_KINDS, RESULT_SCHEMAS,
  type Claim, type Concept, type EvidenceRef, type Objective, type Question, type ReelDraft, type Scene, type Stage, type Unit,
} from "../schema/index.ts";
import { findCycle } from "./graph.ts";

/** What the course already holds. `concepts`, `reelIds` and `questionIds` leave out the task being checked. */
export interface Context {
  chunkText: (id: string) => string | undefined;
  units: Unit[];
  objectives: Objective[];
  concepts: Concept[];
  reelIds: Set<string>;
  questionIds: Set<string>;
}

export type Result<S extends Stage> = z.infer<(typeof RESULT_SCHEMAS)[S]>;
type Report = (message: string) => void;

export function parseResult<S extends Stage>(stage: S, value: unknown): { data: Result<S> } | { errors: string[] } {
  const parsed = RESULT_SCHEMAS[stage].safeParse(value);
  if (parsed.success) return { data: parsed.data as Result<S> };
  return { errors: parsed.error.issues.map((i) => `${pathText(i.path)}: ${i.message}`) };
}

const pathText = (path: PropertyKey[]) =>
  path.reduce<string>((s, p) => (typeof p === "number" ? `${s}[${p}]` : s ? `${s}.${String(p)}` : String(p)), "") || "result";

const collect = (check: (report: Report) => void): string[] => {
  const errors: string[] = [];
  check((m) => errors.push(m));
  return errors;
};

function unique(values: string[], what: string, report: Report) {
  for (const v of new Set(values.filter((v, i) => values.indexOf(v) !== i))) report(`${what} "${v}" is used more than once.`);
}

function known(ids: string[], valid: string[], where: string, what: string, report: Report) {
  for (const id of ids) if (!valid.includes(id)) report(`${where} refers to ${what} "${id}", which does not exist. Known: ${valid.slice(0, 20).join(", ") || "none"}.`);
}

// ---------------------------------------------------------------- quotes

/** Drops everything PDF extraction and typing habits change: spacing, quote marks, ligatures, dash style. */
const squash = (s: string) =>
  s.normalize("NFKC").replace(/[\u2018\u2019\u201A\u201B`\u00B4]/g, "'").replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"').replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\s\u00AD\u200B]+/g, "");
const dehyphenate = (s: string) => s.replace(/[-\u2010\u00AD][ \t]*\r?\n\s*/g, "");

export function quoteFound(quote: string, text: string): boolean {
  return squash(text).includes(squash(quote)) || squash(dehyphenate(text)).includes(squash(dehyphenate(quote)));
}

function checkEvidence(refs: EvidenceRef[], where: string, ctx: Context, report: Report) {
  for (const [i, { chunkId, quote }] of refs.entries()) {
    const text = ctx.chunkText(chunkId);
    if (text === undefined) report(`${where}.evidence[${i}]: there is no chunk "${chunkId}". Use a chunkId exactly as given in the evidence.`);
    else if (!quoteFound(quote, text)) report(`${where}.evidence[${i}]: the quote "${short(quote)}" is not in chunk "${chunkId}". Copy one continuous passage from that chunk word for word.`);
  }
}

const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}...` : s);

// ---------------------------------------------------------------- outline and concepts

export const checkOutline = (r: Result<"outline">, ctx: Context) =>
  collect((report) => {
    // When a plan is extended, the context holds the plan so far and the result only what is added to it.
    const units = [...ctx.units, ...r.units.filter((u) => !ctx.units.some((x) => x.id === u.id))];
    unique(r.units.map((u) => u.id), "Unit id", report);
    unique(units.map((u) => String(u.order)), "Unit order", report);
    unique(r.objectives.map((o) => o.id), "Objective id", report);
    r.objectives.forEach((o, i) => {
      const before = ctx.objectives.find((x) => x.id === o.id);
      if (before && (before.text !== o.text || before.unitId !== o.unitId)) report(`objectives[${i}].id "${o.id}" already belongs to "${short(before.text)}". Give the new objective its own id.`);
      known([o.unitId], units.map((u) => u.id), `objectives[${i}].unitId`, "unit", report);
      if (o.status === "supported" && !o.evidence.length) report(`objectives[${i}] is "supported" but cites no evidence. Cite the chunk that teaches it, or mark it "missing".`);
      checkEvidence(o.evidence, `objectives[${i}]`, ctx, report);
    });
    r.dates.forEach((d, i) => {
      checkEvidence(d.evidence, `dates[${i}]`, ctx, report);
      const day = Number(d.date.slice(8));
      if (!d.evidence.some((e) => new RegExp(`(^|\\D)0?${day}(\\D|$)`).test(e.quote))) report(`dates[${i}]: the quote does not contain the day ${day}. Cite the line that states the date, or leave it out.`);
    });
    if (!ctx.units.length && r.objectives.every((o) => o.status === "missing")) report("Every objective is missing, so there is nothing to teach. Derive objectives from the material that exists.");
  });

export const checkConcepts = (r: Result<"concepts">, unitId: string, ctx: Context) =>
  collect((report) => {
    const teachable = ctx.objectives.filter((o) => o.unitId === unitId && o.status !== "missing");
    const own = r.concepts.map((c) => c.id);
    unique(own, "Concept id", report);
    for (const id of own) if (ctx.concepts.some((c) => c.id === id)) report(`Concept id "${id}" is already used in this course.`);
    const order = new Map(ctx.units.map((u) => [u.id, u.order]));
    const here = order.get(unitId) ?? 0;
    const usable = [...ctx.concepts.filter((c) => (order.get(c.unitId) ?? 0) <= here).map((c) => c.id), ...own];
    r.concepts.forEach((c, i) => {
      const at = `concepts[${i}] (${c.id})`;
      if (c.unitId !== unitId) report(`${at}.unitId must be "${unitId}".`);
      for (const id of c.objectiveIds) {
        if (ctx.objectives.find((o) => o.id === id)?.status === "missing") report(`${at} teaches objective "${id}", which has no course material. Remove it.`);
        else known([id], teachable.map((o) => o.id), `${at}.objectiveIds`, "objective", report);
      }
      known(c.prerequisites, usable, `${at}.prerequisites`, "concept", report);
      checkEvidence(c.evidence, at, ctx, report);
    });
    for (const o of teachable) if (o.status === "supported" && ![...ctx.concepts, ...r.concepts].some((c) => c.objectiveIds.includes(o.id))) report(`Objective "${o.id}" (${short(o.text)}) is not covered by any concept.`);
    // A re-planned unit must not pull the floor from under units planned after it.
    const everyId = [...own, ...ctx.concepts.map((c) => c.id)];
    for (const c of ctx.concepts) for (const p of c.prerequisites) if (!everyId.includes(p)) report(`Concept "${c.id}" in another unit needs "${p}". Keep a concept with that id.`);
    const cycle = findCycle([...ctx.concepts, ...r.concepts]);
    if (cycle) report(`Prerequisites form a cycle: ${cycle.join(" -> ")}. Remove one of these links.`);
  });

// ---------------------------------------------------------------- lessons

export const checkLesson = (r: Result<"lesson">, conceptId: string, ctx: Context) => checkReel(r.reel, "reel", conceptId, "core", ctx);

/** Narration length in words. Remedial reels are short on purpose. */
const WORDS = { core: [60, 190], remedial: [35, 190] } as const;

const isDiagram = (s: Scene) => (DIAGRAM_KINDS as readonly string[]).includes(s.kind);

/** The diagram kind that carries the most beats. */
export function mainKind(reel: ReelDraft): string {
  const beats = new Map<string, number>();
  for (const s of reel.scenes) if (isDiagram(s)) beats.set(s.kind, (beats.get(s.kind) ?? 0) + s.beats.length);
  return [...beats].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "none";
}

const checkReel = (reel: ReelDraft, at: string, conceptId: string, role: "core" | "remedial", ctx: Context) =>
  collect((report) => {
    if (reel.conceptId !== conceptId) report(`${at}.conceptId must be "${conceptId}".`);
    if (reel.role !== role) report(`${at}.role must be "${role}".`);
    if (ctx.reelIds.has(reel.id)) report(`${at}.id "${reel.id}" is already used by another reel.`);

    reel.scenes.forEach((s, i) => {
      if (s.kind === "hook" && i > 0) report(`${at}.scenes[${i}]: a hook may only be the first scene.`);
      if (s.kind === "recap" && i < reel.scenes.length - 1) report(`${at}.scenes[${i}]: a recap may only be the last scene.`);
      checkScene(s, `${at}.scenes[${i}]`, report);
    });
    const beats = reel.scenes.reduce((n, s) => n + s.beats.length, 0);
    const drawn = reel.scenes.filter(isDiagram).reduce((n, s) => n + s.beats.length, 0);
    if (!drawn) report(`${at} has no diagram scene. Add at least one of: ${DIAGRAM_KINDS.join(", ")}.`);
    else if (drawn / beats < 0.6) report(`${at}: only ${drawn} of ${beats} beats are in diagram scenes. At least 60% must be; move the explanation into a diagram.`);
    const words = reel.scenes.flatMap((s) => s.beats.map((b) => b.say)).reduce((n, say) => n + say.split(/\s+/).length, 0);
    const [min, max] = WORDS[role];
    if (words < min || words > max) report(`${at}: the narration is ${words} words. A ${role} reel needs ${min} to ${max}.`);

    reel.claims.forEach((c: Claim, i) => {
      if (c.origin === "source" && !c.evidence.length) report(`${at}.claims[${i}] has origin "source" but no evidence. Quote the source, or mark it "generated" if it is your own analogy or example.`);
      checkEvidence(c.evidence, `${at}.claims[${i}]`, ctx, report);
    });
    if (reel.claims.every((c) => c.origin === "generated")) report(`${at}.claims: at least one claim must come from the source.`);
    checkEvidence(reel.deeper.evidence, `${at}.deeper`, ctx, report);
    if (reel.sim?.engine === "address-translation") unique(reel.sim.pageTable.map((p) => String(p.vpn)), `${at}.sim.pageTable: vpn`, report);
    if (reel.sim?.engine === "binary-search" && !ascending(reel.sim.values)) report(`${at}.sim.values must be sorted for binary search.`);
  });

const ascending = (xs: number[]) => xs.every((x, i) => i === 0 || x >= xs[i - 1]!);

/** Every id, index and range a scene uses must exist, or the player would draw nothing at that beat. */
function checkScene(s: Scene, at: string, report: Report) {
  const beat = (i: number) => `${at}.beats[${i}]`;
  const reveals = (counts: number[], total: number, name: string) => {
    if (!ascending(counts)) report(`${at}: ${name} must never go down between beats.`);
    if (Math.max(...counts) > total) report(`${at}: ${name} goes up to ${Math.max(...counts)} but there are only ${total}.`);
    else if (counts.at(-1)! < total) report(`${at}: the last beat shows ${counts.at(-1)} of ${total}. Reveal all of them or remove the rest.`);
  };
  if (isDiagram(s)) {
    const states = s.beats.map(({ say: _, ...state }) => JSON.stringify(state));
    states.forEach((state, i) => {
      if (i && state === states[i - 1]) report(`${beat(i)} changes nothing on screen. Give it a visual change that matches its words, or merge it with the beat before.`);
    });
  }

  switch (s.kind) {
    case "hook":
      break;

    case "graph": {
      const nodes = s.nodes.map((n) => n.id);
      const edges = s.edges.map((e) => e.id);
      const all = [...nodes, ...edges];
      unique(all, `${at}: node or edge id`, report);
      unique(s.nodes.map((n) => `col ${n.col}, row ${n.row}`), `${at}: cell`, report);
      s.edges.forEach((e, i) => known([e.from, e.to], nodes, `${at}.edges[${i}]`, "node", report));
      const visible = new Set<string>();
      const shown = new Set<string>();
      s.beats.forEach((b, i) => {
        known([...b.show, ...b.hide, ...b.highlight, ...Object.keys(b.relabel)], all, beat(i), "node or edge", report);
        known(b.flow, edges, `${beat(i)}.flow`, "edge", report);
        for (const id of b.show) {
          visible.add(id);
          shown.add(id);
        }
        for (const id of b.hide) visible.delete(id);
        for (const id of new Set([...b.highlight, ...b.flow])) if (all.includes(id) && !visible.has(id)) report(`${beat(i)} uses "${id}" while it is not shown. Add it to "show".`);
        for (const e of s.edges) if (visible.has(e.id) && !(visible.has(e.from) && visible.has(e.to))) report(`${beat(i)}: edge "${e.id}" is visible but one of its nodes is not.`);
      });
      const never = all.filter((id) => !shown.has(id));
      if (never.length) report(`${at}: never shown: ${never.join(", ")}. Show them in a beat or remove them.`);
      break;
    }

    case "grid":
      s.rows.forEach((r, i) => {
        if (r.cells.length !== s.columns.length) report(`${at}.rows[${i}] has ${r.cells.length} cells but there are ${s.columns.length} columns.`);
      });
      s.beats.forEach((b, i) => {
        for (const c of [...b.highlight, ...b.set]) if (c.row >= s.rows.length || (c.col ?? 0) >= s.columns.length) report(`${beat(i)}: cell row ${c.row}, col ${c.col ?? 0} is outside the grid of ${s.rows.length} rows and ${s.columns.length} columns (counting from 0).`);
      });
      break;

    case "array": {
      const ids = s.items.map((i) => i.id);
      unique(ids, `${at}: item id`, report);
      if (new Set(s.items.map((i) => i.size === undefined)).size > 1) report(`${at}.items: give every item a size, or none.`);
      s.beats.forEach((b, i) => {
        known(b.order, ids, `${beat(i)}.order`, "item", report);
        unique(b.order, `${beat(i)}.order: item`, report);
        known([...b.highlight, ...b.dim], b.order, beat(i), "item in this beat's order", report);
        for (const [name, index] of Object.entries(b.pointers)) if (index >= b.order.length) report(`${beat(i)}: pointer "${name}" is at ${index} but the last index is ${b.order.length - 1}.`);
      });
      break;
    }

    case "containers": {
      const boxes = s.containers.map((c) => c.id);
      const items = s.items.map((i) => i.id);
      unique(boxes, `${at}: container id`, report);
      unique(items, `${at}: item id`, report);
      s.beats.forEach((b, i) => {
        const placed = Object.values(b.place).flat();
        known(Object.keys(b.place), boxes, `${beat(i)}.place`, "container", report);
        known(placed, items, `${beat(i)}.place`, "item", report);
        unique(placed, `${beat(i)}.place: item`, report);
        known(b.highlight, placed, `${beat(i)}.highlight`, "placed item", report);
        for (const c of s.containers) {
          const held = b.place[c.id]?.length ?? 0;
          if (c.capacity && held > c.capacity) report(`${beat(i)}: container "${c.id}" holds ${held} items but its capacity is ${c.capacity}.`);
        }
      });
      break;
    }

    case "timeline": {
      const tracks = s.tracks.map((t) => t.id);
      const marks = [...s.spans, ...s.arrows].map((x) => x.id);
      unique(tracks, `${at}: track id`, report);
      unique(marks, `${at}: span or arrow id`, report);
      s.spans.forEach((p, i) => {
        known([p.track], tracks, `${at}.spans[${i}]`, "track", report);
        if (p.end <= p.start) report(`${at}.spans[${i}] must end after it starts.`);
      });
      s.arrows.forEach((a, i) => known([a.fromTrack, a.toTrack], tracks, `${at}.arrows[${i}]`, "track", report));
      s.beats.forEach((b, i) => known(b.highlight, marks, `${beat(i)}.highlight`, "span or arrow", report));
      if (!ascending(s.beats.map((b) => b.until))) report(`${at}: "until" must never go down between beats.`);
      break;
    }

    case "code":
      s.beats.forEach((b, i) => {
        for (const n of b.highlight) if (n > s.lines.length) report(`${beat(i)} highlights line ${n} but the code has ${s.lines.length} lines (counting from 1).`);
      });
      break;

    case "equation":
      s.beats.forEach((b, i) => {
        try {
          toMathml(b.latex);
        } catch (e) {
          report(`${beat(i)}.latex does not compile: ${(e as Error).message.replace(/\u0332/g, "")}`);
        }
      });
      break;

    case "chart": {
      const ids = s.series.map((x) => x.id);
      unique(ids, `${at}: series id`, report);
      if (s.x.min >= s.x.max || s.y.min >= s.y.max) report(`${at}: each axis needs min below max.`);
      const inside = (x: number, y: number) => x >= s.x.min && x <= s.x.max && y >= s.y.min && y <= s.y.max;
      s.series.forEach((x, i) => {
        const out = x.points.find(([px, py]) => !inside(px, py));
        if (out) report(`${at}.series[${i}] has point (${out.join(", ")}) outside the axes.`);
      });
      for (const [name, axis] of [["x", s.x], ["y", s.y]] as const) for (const t of axis.ticks) if (t.at < axis.min || t.at > axis.max) report(`${at}.${name}: tick ${t.at} is outside the axis.`);
      const visible = new Set<string>();
      s.beats.forEach((b, i) => {
        known([...b.show, ...b.highlight], ids, beat(i), "series", report);
        for (const id of b.show) visible.add(id);
        for (const id of b.highlight) if (ids.includes(id) && !visible.has(id)) report(`${beat(i)} highlights series "${id}" before it is shown. Add it to "show".`);
        if (b.marker && !inside(b.marker.x, b.marker.y)) report(`${beat(i)}: the marker is outside the axes.`);
      });
      const never = ids.filter((id) => !visible.has(id));
      if (never.length) report(`${at}: series never shown: ${never.join(", ")}.`);
      break;
    }

    case "compare":
      reveals(s.beats.map((b) => b.rowsShown), s.rows.length, "rowsShown");
      break;

    case "recap":
      reveals(s.beats.map((b) => b.pointsShown), s.points.length, "pointsShown");
      break;
  }
}

export const toMathml = (latex: string) => katex.renderToString(latex, { output: "mathml", displayMode: true, throwOnError: true, strict: "ignore" });

// ---------------------------------------------------------------- questions

export const checkAssess = (r: Result<"assess">, conceptId: string, core: ReelDraft, ctx: Context) => [
  ...collect((report) => {
    unique(r.questions.map((q) => q.id), "Question id", report);
    r.questions.forEach((q, i) => {
      if (q.conceptId !== conceptId) report(`questions[${i}].conceptId must be "${conceptId}".`);
      if (ctx.questionIds.has(q.id)) report(`questions[${i}].id "${q.id}" is already used by another question.`);
      checkEvidence(q.evidence, `questions[${i}]`, ctx, report);
      checkAnswer(q, `questions[${i}]`, report);
    });
    if (mainKind(r.remedial) === mainKind(core)) report(`remedial explains mainly with a "${mainKind(core)}" scene, like the core reel. Use a different kind of scene and a different approach.`);
  }),
  ...checkReel(r.remedial, "remedial", conceptId, "remedial", ctx),
];

function checkAnswer(q: Question, at: string, report: Report) {
  const distinct = (texts: string[], what: string) => unique(texts.map((t) => t.toLowerCase().replace(/\s+/g, " ")), `${at}: ${what}`, report);
  if (q.type === "mcq" || q.type === "multi") {
    const ids = q.choices.map((c) => c.id);
    const right = q.type === "mcq" ? [q.answer] : q.answers;
    unique(ids, `${at}: choice id`, report);
    distinct(q.choices.map((c) => c.text), "choice text");
    unique(right, `${at}: answer`, report);
    known(right, ids, `${at}: the answer`, "choice", report);
    for (const c of q.choices) if (!right.includes(c.id) && !c.misconception) report(`${at}: wrong choice "${c.id}" needs a misconception that names the belief behind it.`);
  }
  if (q.type === "order") {
    const ids = q.items.map((i) => i.id);
    unique(ids, `${at}: item id`, report);
    distinct(q.items.map((i) => i.text), "item text");
    if ([...ids].sort().join() !== [...q.answer].sort().join()) report(`${at}.answer must list every item id exactly once: ${ids.join(", ")}.`);
  }
  if (q.type === "match") {
    unique(q.pairs.map((p) => p.id), `${at}: pair id`, report);
    distinct(q.pairs.map((p) => p.left), "left side");
    distinct(q.pairs.map((p) => p.right), "right side");
  }
}

// ---------------------------------------------------------------- verdicts

/** Everything the checker has to rule on. */
export function verifyTargets(core: ReelDraft, remedial: ReelDraft, questions: Question[]): string[] {
  return [
    ...[core, remedial].flatMap((r) => [...r.claims.map((_, i) => `claim:${r.id}:${i}`), ...r.scenes.map((_, i) => `scene:${r.id}:${i}`)]),
    ...questions.map((q) => `question:${q.id}`),
  ];
}

export const checkVerify = (r: Result<"verify">, targets: string[]) =>
  collect((report) => {
    const given = r.verdicts.map((v) => v.target);
    unique(given, "Verdict target", report);
    for (const t of given) if (!targets.includes(t)) report(`Verdict target "${t}" is not part of this lesson.`);
    const absent = targets.filter((t) => !given.includes(t));
    if (absent.length) report(`No verdict for: ${absent.join(", ")}.`);
  });
