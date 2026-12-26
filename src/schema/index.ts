/**
 * Skroll shared contracts. Every module imports its types from here and nowhere else.
 *
 * Timing rule: authors never write milliseconds. A scene is a list of beats, each beat is one
 * spoken/captioned sentence plus the visual change that happens while it is said. The build step
 * measures the narration (or estimates reading time) and derives `Timeline`. This keeps captions,
 * voice and animation in sync by construction.
 */
import { z } from "zod";

export const SCHEMA_VERSION = 1;

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "lowercase kebab-case id, max 64 chars");
/** Plain text only. Renderers must use text nodes; angle brackets are fine in code, never parsed. */
const text = (max: number) => z.string().trim().min(1).max(max);

export const EvidenceRef = z.strictObject({
  chunkId: z.string().min(1).max(120),
  /** Verbatim from the chunk (whitespace-insensitive). The engine rejects quotes it cannot find. */
  quote: text(300),
});

export const Claim = z.strictObject({
  text: text(300),
  /** source = stated by the cited material. generated = analogy/example the author added. */
  origin: z.enum(["source", "generated"]),
  evidence: z.array(EvidenceRef).max(4),
});

// ---------------------------------------------------------------- scenes

/** `say` is both narration and caption. */
const say = text(220);
const alt = text(400);
const beats = <T extends z.ZodRawShape>(shape: T, min = 1) =>
  z.array(z.strictObject({ say, ...shape })).min(min).max(8);

const HookScene = z.strictObject({
  kind: z.literal("hook"),
  alt,
  headline: text(70),
  /** One concrete stake or question under the headline. */
  sub: text(110).optional(),
  beats: beats({}).max(2),
});

const nodeId = id;
const GraphScene = z.strictObject({
  kind: z.literal("graph"),
  alt,
  title: text(60),
  /** Portrait grid: col 0-2, row 0-5. No two nodes may share a cell. */
  nodes: z
    .array(
      z.strictObject({
        id: nodeId,
        label: text(22),
        sub: text(28).optional(),
        shape: z.enum(["box", "round", "circle", "diamond", "cylinder"]).default("box"),
        tone: z.enum(["a", "b", "c", "neutral"]).default("neutral"),
        col: z.int().min(0).max(2),
        row: z.int().min(0).max(5),
      }),
    )
    .min(2)
    .max(12),
  edges: z
    .array(
      z.strictObject({
        id: nodeId,
        from: nodeId,
        to: nodeId,
        label: text(20).optional(),
        dashed: z.boolean().default(false),
      }),
    )
    .max(16),
  /** Elements stay visible once shown. `flow` sends a moving token along those edges this beat. */
  beats: beats({
    show: z.array(nodeId).max(28).default([]),
    hide: z.array(nodeId).max(28).default([]),
    highlight: z.array(nodeId).max(8).default([]),
    flow: z.array(nodeId).max(4).default([]),
    relabel: z.record(nodeId, text(22)).default({}),
  }),
});

const GridScene = z.strictObject({
  kind: z.literal("grid"),
  alt,
  title: text(60),
  /** Tables, page tables, matrices, bitmaps, DP tables. */
  columns: z.array(text(14)).min(1).max(6),
  rows: z.array(z.strictObject({ header: text(14).optional(), cells: z.array(z.string().max(14)) })).min(1).max(9),
  beats: beats({
    highlight: z.array(z.strictObject({ row: z.int().min(0), col: z.int().min(0).optional() })).max(12).default([]),
    set: z.array(z.strictObject({ row: z.int().min(0), col: z.int().min(0), value: z.string().max(14) })).max(12).default([]),
  }),
});

const ArrayScene = z.strictObject({
  kind: z.literal("array"),
  alt,
  title: text(60),
  /** Each beat gives full state; equal item ids animate to their new index. */
  items: z
    .array(
      z.strictObject({
        id,
        label: text(6),
        /** For memory blocks: draws the item this many units wide, in proportion to the others. Give it to all items or none. */
        size: z.int().min(1).max(64).optional(),
      }),
    )
    .min(2)
    .max(10),
  beats: beats({
    order: z.array(id).min(1).max(10),
    pointers: z.record(text(8), z.int().min(0).max(9)).default({}),
    highlight: z.array(id).max(10).default([]),
    dim: z.array(id).max(10).default([]),
  }),
});

const ContainersScene = z.strictObject({
  kind: z.literal("containers"),
  alt,
  title: text(60),
  /** Stacks, queues, heaps, wait lists, fd tables, address-space regions. Items move between them. */
  containers: z
    .array(z.strictObject({ id, label: text(20), layout: z.enum(["stack", "queue", "set"]), capacity: z.int().min(1).max(8).optional() }))
    .min(1)
    .max(4),
  items: z.array(z.strictObject({ id, label: text(16), tone: z.enum(["a", "b", "c", "neutral"]).default("neutral") })).min(1).max(12),
  beats: beats({
    /** Full placement for this beat: container id -> ordered item ids. Omitted items are hidden. */
    place: z.record(id, z.array(id).max(8)),
    highlight: z.array(id).max(8).default([]),
    /** Small live values, e.g. {"sem": "0"}. */
    vars: z.record(text(14), z.string().max(14)).default({}),
  }),
});

const TimelineScene = z.strictObject({
  kind: z.literal("timeline"),
  alt,
  title: text(60),
  /** Tracks are threads, processes, hosts or themes. Units are abstract 0-100 positions. */
  tracks: z.array(z.strictObject({ id, label: text(16) })).min(1).max(4),
  spans: z
    .array(
      z.strictObject({
        id,
        track: id,
        start: z.number().min(0).max(100),
        end: z.number().min(0).max(100),
        label: text(20),
        tone: z.enum(["a", "b", "c", "neutral"]).default("neutral"),
      }),
    )
    .min(1)
    .max(16),
  arrows: z.array(z.strictObject({ id, fromTrack: id, toTrack: id, at: z.number().min(0).max(100), label: text(18).optional() })).max(8).default([]),
  /** Time playhead reached by the end of the beat; must not decrease. */
  beats: beats({ until: z.number().min(0).max(100), highlight: z.array(id).max(6).default([]) }),
});

const CodeScene = z.strictObject({
  kind: z.literal("code"),
  alt,
  title: text(60),
  language: z.enum(["c", "cpp", "python", "java", "js", "bash", "asm", "text"]),
  lines: z.array(z.string().max(46)).min(1).max(18),
  beats: beats({
    /** 1-based line numbers. */
    highlight: z.array(z.int().min(1)).max(8).default([]),
    vars: z.record(text(14), z.string().max(18)).default({}),
    /** Full program output so far. */
    output: z.string().max(160).optional(),
  }),
});

const EquationScene = z.strictObject({
  kind: z.literal("equation"),
  alt,
  title: text(60),
  /** LaTeX, compiled to MathML at build time. Each beat reveals one step. */
  beats: beats({ latex: text(200), note: text(60).optional() }),
});

const ChartScene = z.strictObject({
  kind: z.literal("chart"),
  alt,
  title: text(60),
  chart: z.enum(["line", "bar", "scatter"]),
  x: z.strictObject({ label: text(24), min: z.number(), max: z.number(), ticks: z.array(z.strictObject({ at: z.number(), label: z.string().max(10) })).max(8).default([]) }),
  y: z.strictObject({ label: text(24), min: z.number(), max: z.number(), ticks: z.array(z.strictObject({ at: z.number(), label: z.string().max(10) })).max(8).default([]) }),
  series: z
    .array(z.strictObject({ id, label: text(20), tone: z.enum(["a", "b", "c", "neutral"]).default("a"), points: z.array(z.tuple([z.number(), z.number()])).min(1).max(60) }))
    .min(1)
    .max(4),
  /** Series stay visible once shown. */
  beats: beats({
    show: z.array(id).max(4).default([]),
    highlight: z.array(id).max(4).default([]),
    marker: z.strictObject({ x: z.number(), y: z.number(), label: text(20) }).optional(),
  }),
});

const CompareScene = z.strictObject({
  kind: z.literal("compare"),
  alt,
  title: text(60),
  left: text(20),
  right: text(20),
  rows: z.array(z.strictObject({ aspect: text(20), left: text(48), right: text(48) })).min(2).max(5),
  /** Rows visible by the end of the beat; must not decrease. */
  beats: beats({ rowsShown: z.int().min(0).max(5) }),
});

const RecapScene = z.strictObject({
  kind: z.literal("recap"),
  alt,
  points: z.array(text(80)).min(1).max(4),
  beats: beats({ pointsShown: z.int().min(0).max(4) }).max(4),
});

export const Scene = z.discriminatedUnion("kind", [
  HookScene, GraphScene, GridScene, ArrayScene, ContainersScene, TimelineScene,
  CodeScene, EquationScene, ChartScene, CompareScene, RecapScene,
]);
/** Everything except hook and recap counts as a diagram. */
export const DIAGRAM_KINDS = ["graph", "grid", "array", "containers", "timeline", "code", "equation", "chart", "compare"] as const;

// ---------------------------------------------------------------- simulations (hands-on, allowlisted engines)

export const Sim = z.discriminatedUnion("engine", [
  z.strictObject({ engine: z.literal("address-translation"), prompt: text(160), pageBits: z.int().min(4).max(12), pageTable: z.array(z.strictObject({ vpn: z.int().min(0).max(15), pfn: z.int().min(0).max(15), valid: z.boolean() })).min(2).max(8) }),
  z.strictObject({ engine: z.literal("free-list"), prompt: text(160), heapSize: z.int().min(32).max(256), policy: z.enum(["first-fit", "best-fit"]) }),
  z.strictObject({ engine: z.literal("lock-interleaving"), prompt: text(160), threads: z.int().min(2).max(3), increments: z.int().min(1).max(3) }),
  z.strictObject({ engine: z.literal("binary-search"), prompt: text(160), values: z.array(z.int()).min(3).max(12) }),
  /** Loss is always f(w) = w^2, so the update is w - rate * 2w. */
  z.strictObject({ engine: z.literal("gradient-descent"), prompt: text(160), start: z.number().min(-4).max(4), rate: z.number().min(0.01).max(1.2) }),
]);

// ---------------------------------------------------------------- lessons

export const ReelFormat = z.enum(["explainer", "walkthrough", "code-trace", "comparison", "timeline", "misconception", "recap"]);
export const ReelRole = z.enum(["core", "remedial"]);
export const THEMES = ["notebook", "poster", "nightboard"] as const;
export const Theme = z.enum(THEMES);

/** What the lesson author submits. */
export const ReelDraft = z.strictObject({
  id,
  conceptId: id,
  role: ReelRole,
  format: ReelFormat,
  title: text(60),
  scenes: z.array(Scene).min(2).max(6),
  claims: z.array(Claim).min(1).max(12),
  /** Shown by "Explain more". */
  deeper: z.strictObject({ paragraphs: z.array(text(700)).min(1).max(5), evidence: z.array(EvidenceRef).min(1).max(6) }),
  sim: Sim.optional(),
});

const choice = z.strictObject({
  id,
  text: text(140),
  /** For wrong choices: the belief that leads here, phrased to the learner. */
  misconception: text(200).optional(),
});
const qBase = { id, conceptId: id, prompt: text(400), code: z.string().max(900).optional(), rationale: text(500), evidence: z.array(EvidenceRef).min(1).max(4), difficulty: z.int().min(1).max(3) };

export const Question = z.discriminatedUnion("type", [
  z.strictObject({ ...qBase, type: z.literal("mcq"), choices: z.array(choice).min(3).max(5), answer: id }),
  z.strictObject({ ...qBase, type: z.literal("multi"), choices: z.array(choice).min(3).max(6), answers: z.array(id).min(1).max(6) }),
  z.strictObject({ ...qBase, type: z.literal("truefalse"), answer: z.boolean() }),
  z.strictObject({ ...qBase, type: z.literal("order"), items: z.array(z.strictObject({ id, text: text(100) })).min(3).max(6), answer: z.array(id).min(3).max(6) }),
  z.strictObject({ ...qBase, type: z.literal("numeric"), answer: z.number(), tolerance: z.number().min(0), unit: z.string().max(12).optional() }),
  z.strictObject({ ...qBase, type: z.literal("output"), answer: text(80) }),
  z.strictObject({ ...qBase, type: z.literal("match"), pairs: z.array(z.strictObject({ id, left: text(50), right: text(90) })).min(3).max(5) }),
]);

// ---------------------------------------------------------------- course graph

export const Unit = z.strictObject({ id, title: text(80), order: z.int().min(0) });
export const Objective = z.strictObject({
  id, unitId: id, text: text(240),
  evidence: z.array(EvidenceRef).max(4),
  /** missing = the syllabus asks for it but no teaching material was found. Never invent it. */
  status: z.enum(["supported", "missing", "ambiguous"]),
});
export const Concept = z.strictObject({
  id, unitId: id, objectiveIds: z.array(id).min(1).max(6),
  title: text(70), summary: text(300),
  prerequisites: z.array(id).max(6),
  evidence: z.array(EvidenceRef).min(1).max(8),
  difficulty: z.int().min(1).max(3),
});

// ---------------------------------------------------------------- task payloads (what the host model submits)

/** An exam or a deadline the course files state. The learner confirms it before anything is planned around it. */
export const CourseDate = z.strictObject({ label: text(60), date: z.iso.date(), kind: z.enum(["exam", "assignment"]), evidence: z.array(EvidenceRef).min(1).max(2) });
/** Units and objectives may only be empty when a plan is being extended and the new files teach nothing new. */
export const OutlineResult = z.strictObject({ title: text(100), units: z.array(Unit).max(20), objectives: z.array(Objective).max(120), dates: z.array(CourseDate).max(20).default([]) });
export const ConceptsResult = z.strictObject({ concepts: z.array(Concept).min(1).max(14) });
export const LessonResult = z.strictObject({ reel: ReelDraft });
/** remedial: a second explanation using a different scene mix, shown after a miss. */
export const AssessResult = z.strictObject({ questions: z.array(Question).min(2).max(6), remedial: ReelDraft });
export const VerifyResult = z.strictObject({
  verdicts: z.array(z.strictObject({
    /** "claim:<reelId>:<index>" or "question:<questionId>" or "scene:<reelId>:<index>" */
    target: z.string().max(160),
    ok: z.boolean(),
    reason: text(400),
  })).min(1).max(60),
});
export const STAGES = ["outline", "concepts", "lesson", "assess", "verify"] as const;
export const RESULT_SCHEMAS = { outline: OutlineResult, concepts: ConceptsResult, lesson: LessonResult, assess: AssessResult, verify: VerifyResult } as const;

// ---------------------------------------------------------------- compiled bundle (what the player reads)

/** beatStarts[sceneIndex][beatIndex] and total, in ms from reel start. */
export const Timeline = z.strictObject({ beatStarts: z.array(z.array(z.int().min(0))), totalMs: z.int().min(1) });
export const Reel = ReelDraft.extend({
  theme: Theme,
  timeline: Timeline,
  /** Relative path (audio/<reelId>.mp3) or absent when the reel is caption-only. */
  audio: z.string().regex(/^audio\/[a-z0-9-]+\.mp3$/).optional(),
  questionIds: z.array(id),
  /** MathML per equation beat: mathml[sceneIndex][beatIndex]. Produced by KaTeX at build, trusted. */
  mathml: z.record(z.string(), z.array(z.string())).default({}),
  /** The course version in which this lesson last changed. */
  since: z.int().min(1).optional(),
});
export const SourceEntry = z.strictObject({ chunkId: z.string(), docTitle: z.string(), locator: z.string() });
export const CourseBundle = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  courseId: id,
  version: z.int().min(1),
  title: text(100),
  builtAt: z.string(),
  units: z.array(Unit),
  objectives: z.array(Objective),
  /** Topologically sorted. */
  concepts: z.array(Concept),
  /** Core reels in feed order, then remedial reels. */
  reels: z.array(Reel),
  questions: z.array(Question),
  /** Only chunks actually cited. Never the full source text. */
  sources: z.array(SourceEntry),
  dates: z.array(CourseDate).optional(),
  /** The course version in which a question last changed, for those that did. */
  questionsSince: z.record(z.string(), z.int().min(1)).optional(),
  coverage: z.strictObject({ objectives: z.int(), supported: z.int(), taught: z.int(), practiced: z.int(), missing: z.array(id) }),
});

// ---------------------------------------------------------------- learner events

/** What the learner said about their exam. */
export const Exam = z.strictObject({ date: z.iso.date(), unitIds: z.array(id).min(1).max(20), minutes: z.int().min(5).max(240) });

export const StudyEvent = z.strictObject({
  eventId: z.string().min(8).max(64),
  courseId: id,
  bundleVersion: z.int(),
  at: z.iso.datetime(),
  deviceId: z.string().max(64),
  kind: z.enum(["reel-open", "reel-finish", "reel-skip", "answer", "bookmark", "unbookmark", "report", "sim-used", "note", "exam"]),
  conceptId: id.optional(),
  reelId: id.optional(),
  questionId: id.optional(),
  correct: z.boolean().optional(),
  /** Chosen wrong option, used to pick the misconception. */
  choiceId: id.optional(),
  confidence: z.enum(["guess", "unsure", "sure"]).optional(),
  note: z.string().max(300).optional(),
  /** exam only: the latest one counts, and one without this field clears it. */
  exam: Exam.optional(),
});

export type EvidenceRef = z.infer<typeof EvidenceRef>;
export type Claim = z.infer<typeof Claim>;
export type Scene = z.infer<typeof Scene>;
export type SceneOf<K extends Scene["kind"]> = Extract<Scene, { kind: K }>;
export type Sim = z.infer<typeof Sim>;
export type ReelDraft = z.infer<typeof ReelDraft>;
export type Reel = z.infer<typeof Reel>;
export type Theme = z.infer<typeof Theme>;
export type Timeline = z.infer<typeof Timeline>;
export type Question = z.infer<typeof Question>;
export type Unit = z.infer<typeof Unit>;
export type Objective = z.infer<typeof Objective>;
export type Concept = z.infer<typeof Concept>;
export type CourseBundle = z.infer<typeof CourseBundle>;
export type CourseDate = z.infer<typeof CourseDate>;
export type Exam = z.infer<typeof Exam>;
export type StudyEvent = z.infer<typeof StudyEvent>;
export type Stage = (typeof STAGES)[number];
