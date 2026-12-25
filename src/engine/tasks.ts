/** The task queue. States and order are described in docs/ARCHITECTURE.md. */
import { STAGES, type Concept, type Question, type ReelDraft, type Stage } from "../schema/index.ts";
import { SkrollError, type CoursePlan, type CourseStatus, type Setback, type SubmitResult, type TaskPacket, type TaskStatus } from "./api.ts";
import { citations, citedEvidence, documentListing, lessonEvidence, outlineEvidence, unitEvidence } from "./evidence.ts";
import { topoSort } from "./graph.ts";
import { instructions } from "./prompts.ts";
import { getChunk, tx, type Db } from "./store.ts";
import { checkAssess, checkConcepts, checkLesson, checkOutline, checkVerify, mainKind, parseResult, quoteFound, verifyTargets, type Context, type Result } from "./validate.ts";

export const LEASE_MS = 15 * 60_000;
const MAX_ATTEMPTS = 3; // the first try and two repairs
const MAX_VERIFY_ROUNDS = 2;
const MAX_ERRORS = 30;

interface Task {
  id: string;
  stage: Stage;
  unit_id: string | null;
  concept_id: string | null;
  unit_ord: number;
  concept_ord: number;
  state: TaskStatus;
  lease_until: number;
  /** Rejected submissions since the task was last (re)opened. */
  failures: number;
  /** verify only: how often it has sent the lesson back. */
  rounds: number;
  errors: string;
  /** Last submission that was not accepted, for the next attempt to start from. */
  draft: string | null;
  /** The accepted result. */
  result: string | null;
}

const loadTasks = (db: Db) => db.prepare("SELECT * FROM tasks ORDER BY unit_ord, concept_ord, CASE stage WHEN 'outline' THEN 0 WHEN 'concepts' THEN 1 WHEN 'lesson' THEN 2 WHEN 'assess' THEN 3 ELSE 4 END").all() as unknown as Task[];

function update(db: Db, id: string, fields: Partial<Omit<Task, "id">>) {
  const names = Object.keys(fields);
  db.prepare(`UPDATE tasks SET ${names.map((n) => `${n} = ?`).join(", ")} WHERE id = ?`).run(...(Object.values(fields) as (string | number | null)[]), id);
}

const addTask = (db: Db, stage: Stage, unitId: string | null, conceptId: string | null, unitOrd: number, conceptOrd: number) =>
  void db.prepare("INSERT INTO tasks (id, stage, unit_id, concept_id, unit_ord, concept_ord) VALUES (?, ?, ?, ?, ?, ?)").run([stage, conceptId ?? unitId].filter(Boolean).join(":"), stage, unitId, conceptId, unitOrd, conceptOrd);

export function startQueue(db: Db) {
  if (loadTasks(db).length) return;
  addTask(db, "outline", null, null, -1, -1);
  refresh(db);
}

const accepted = <S extends Stage>(tasks: Task[], stage: S, subject: string | null = null): Result<S> | undefined => {
  const t = tasks.find((x) => x.stage === stage && x.state === "accepted" && (x.concept_id ?? x.unit_id) === subject);
  return t ? (JSON.parse(t.result!) as Result<S>) : undefined;
};

/** Everything accepted so far, read from the task results. */
export function loadPlan(db: Db, tasks = loadTasks(db)) {
  const outline = accepted(tasks, "outline");
  const units = [...(outline?.units ?? [])].sort((a, b) => a.order - b.order);
  const concepts = topoSort(units.flatMap((u) => accepted(tasks, "concepts", u.id)?.concepts ?? []), units);
  return { units, objectives: outline?.objectives ?? [], concepts };
}

export interface Lesson {
  concept: Concept;
  core: ReelDraft;
  remedial: ReelDraft;
  questions: Question[];
}
/** Lessons that passed the checker, in plan order. */
export function verifiedLessons(db: Db, concepts: Concept[]): Lesson[] {
  const tasks = loadTasks(db);
  return concepts.flatMap((concept) => {
    const lesson = accepted(tasks, "lesson", concept.id);
    const assess = accepted(tasks, "assess", concept.id);
    return lesson && assess && accepted(tasks, "verify", concept.id) ? [{ concept, core: lesson.reel, remedial: assess.remedial, questions: assess.questions }] : [];
  });
}

// ---------------------------------------------------------------- readiness

/** A unit is settled when nothing in it can still move without a person: done, or parked for review. */
function unitSettled(tasks: Task[], unitId: string): boolean {
  const own = tasks.filter((t) => t.unit_id === unitId);
  const plan = own.find((t) => t.stage === "concepts");
  if (plan?.state === "needs_review") return true;
  return plan?.state === "accepted" && own.filter((t) => t.stage === "verify").every((v) => v.state === "accepted" || own.some((t) => t.concept_id === v.concept_id && t.state === "needs_review"));
}

function dependenciesMet(t: Task, tasks: Task[]): boolean {
  const done = (stage: Stage, subject: string | null) => tasks.some((x) => x.stage === stage && (x.concept_id ?? x.unit_id) === subject && x.state === "accepted");
  const earlierUnits = tasks.filter((x) => x.stage === "concepts" && x.unit_ord < t.unit_ord);
  switch (t.stage) {
    case "outline": return true;
    case "concepts": return earlierUnits.every((x) => x.state === "accepted");
    case "lesson": return earlierUnits.every((x) => unitSettled(tasks, x.unit_id!));
    case "assess": return done("lesson", t.concept_id);
    case "verify": return done("lesson", t.concept_id) && done("assess", t.concept_id);
  }
}

/** Recomputes blocked and ready from scratch, so no transition can be forgotten. Returns the ready count. */
function refresh(db: Db): number {
  const tasks = loadTasks(db);
  let ready = 0;
  for (const t of tasks) {
    if (t.state !== "blocked" && t.state !== "ready") continue;
    const state = dependenciesMet(t, tasks) ? "ready" : "blocked";
    if (state !== t.state) update(db, t.id, { state });
    if (state === "ready") ready++;
  }
  return ready;
}

// ---------------------------------------------------------------- leasing

export function nextTasks(db: Db, now: number, max = 1, unitId?: string, stage?: Stage): TaskPacket[] {
  return tx(db, () => {
    db.prepare("UPDATE tasks SET state = 'ready' WHERE state = 'leased' AND lease_until <= ?").run(now);
    refresh(db);
    const tasks = loadTasks(db);
    return tasks
      .filter((t) => t.state === "ready" && (!unitId || t.unit_id === unitId) && (!stage || t.stage === stage))
      .slice(0, Math.max(0, max))
      .map((t) => {
        update(db, t.id, { state: "leased", lease_until: now + LEASE_MS });
        return packet(db, t, tasks);
      });
  });
}

function packet(db: Db, t: Task, tasks: Task[]): TaskPacket {
  const { units, objectives, concepts } = loadPlan(db, tasks);
  const brief = ({ id, title, summary }: Concept) => ({ id, title, summary });
  const unit = units.find((u) => u.id === t.unit_id);
  const concept = concepts.find((c) => c.id === t.concept_id);
  const about = concept && {
    unit,
    concept,
    objectives: objectives.filter((o) => concept.objectiveIds.includes(o.id)).map((o) => o.text),
    prerequisites: concepts.filter((c) => concept.prerequisites.includes(c.id)).map(brief),
  };
  const lesson = concept && accepted(tasks, "lesson", concept.id);
  const assess = concept && accepted(tasks, "assess", concept.id);

  const work = (): Pick<TaskPacket, "evidence"> & { input: object } => {
    if (t.stage === "outline") return { input: { documents: documentListing(db) }, evidence: outlineEvidence(db) };
    if (t.stage === "concepts") {
      const own = objectives.filter((o) => o.unitId === t.unit_id && o.status !== "missing");
      const evidence = unitEvidence(db, own);
      const docs = new Set(evidence.map((h) => getChunk(db, h.chunkId)!.docId));
      const earlier = concepts.filter((c) => units.find((u) => u.id === c.unitId)!.order < unit!.order).map(brief);
      return { input: { unit, objectives: own, earlierConcepts: earlier, documents: documentListing(db, docs) }, evidence };
    }
    if (t.stage === "lesson") return { input: { ...about }, evidence: lessonEvidence(db, concept!) };
    if (t.stage === "assess") return { input: { ...about, coreMainScene: mainKind(lesson!.reel), reel: lesson!.reel }, evidence: lessonEvidence(db, concept!, lesson) };
    return {
      input: { ...about, targets: verifyTargets(lesson!.reel, assess!.remedial, assess!.questions), reel: lesson!.reel, remedial: assess!.remedial, questions: assess!.questions },
      evidence: citedEvidence(db, [lesson, assess]),
    };
  };
  const { input, evidence } = work();
  // A checker starts fresh every round. It only sees its own last answer when that answer was malformed.
  const showDraft = t.draft && (t.stage !== "verify" || t.failures > 0);
  return {
    taskId: t.id,
    stage: t.stage,
    attempt: t.failures + 1,
    instructions: instructions(t.stage),
    input: showDraft ? { ...input, previousDraft: JSON.parse(t.draft!) } : input,
    evidence,
    repair: JSON.parse(t.errors),
  };
}

// ---------------------------------------------------------------- submitting

export function submit(db: Db, now: number, taskId: string, raw: unknown): SubmitResult {
  return tx(db, () => {
    const tasks = loadTasks(db);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new SkrollError("unknown_task", `There is no task "${taskId}".`, "Use a taskId from the packet you were given.");
    const value = typeof raw === "string" ? fromText(raw) : raw;
    const parsed = parseResult(t.stage, value);
    // Parsing puts keys in schema order, so equal answers compare equal however they were written.
    const payload = "data" in parsed ? JSON.stringify(parsed.data) : null;

    if (t.state === "accepted") {
      if (payload === t.result) return { status: "accepted", next: refresh(db) };
      throw new SkrollError("already_accepted", `Task "${taskId}" was already accepted with a different result.`, "Reopen the task first if it should change.");
    }
    if (t.state === "blocked") {
      // A repeated delivery of the verdicts that just sent the lesson back.
      if (t.stage === "verify" && payload && payload === t.draft) return { status: "sent_back", next: refresh(db) };
      throw new SkrollError("task_blocked", `Task "${taskId}" is waiting for earlier work.`, "Ask for the next ready task instead.");
    }
    if (t.state === "needs_review") throw new SkrollError("needs_review", `Task "${taskId}" is waiting for a person to review it.`, "Reopen it with feedback to try again.");

    const errors = "data" in parsed ? check(db, t, tasks, parsed.data) : parsed.errors;
    if (errors.length) return reject(db, now, t, errors, value);
    if (t.stage === "verify") {
      const failed = (parsed as { data: Result<"verify"> }).data.verdicts.filter((v) => !v.ok);
      if (failed.length) return sendBack(db, now, t, tasks, failed, payload!);
    }
    update(db, t.id, { state: "accepted", result: payload, draft: null, errors: "[]", failures: 0 });
    if (t.stage === "outline") planUnits(db);
    if (t.stage === "concepts") planConcepts(db, t);
    return { status: "accepted", next: refresh(db) };
  });
}

/** Some hosts pass the JSON as text, sometimes in a code fence. */
function fromText(text: string): unknown {
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return text;
  }
}

function check(db: Db, t: Task, tasks: Task[], data: unknown): string[] {
  const { units, objectives, concepts } = loadPlan(db, tasks);
  const others = tasks.filter((x) => x.id !== t.id && x.state === "accepted");
  const reels = others.flatMap((x) => (x.stage === "lesson" ? [JSON.parse(x.result!).reel.id] : x.stage === "assess" ? [JSON.parse(x.result!).remedial.id] : []));
  const questions = others.flatMap((x) => (x.stage === "assess" ? (JSON.parse(x.result!) as Result<"assess">).questions.map((q) => q.id) : []));
  const ctx: Context = { chunkText: (id) => getChunk(db, id)?.text, units, objectives, concepts, reelIds: new Set(reels), questionIds: new Set(questions) };
  switch (t.stage) {
    case "outline": return checkOutline(data as Result<"outline">, ctx);
    case "concepts": return checkConcepts(data as Result<"concepts">, t.unit_id!, ctx);
    case "lesson": return checkLesson(data as Result<"lesson">, t.concept_id!, ctx);
    case "assess": return checkAssess(data as Result<"assess">, t.concept_id!, accepted(tasks, "lesson", t.concept_id)!.reel, ctx);
    case "verify": {
      const assess = accepted(tasks, "assess", t.concept_id)!;
      return checkVerify(data as Result<"verify">, verifyTargets(accepted(tasks, "lesson", t.concept_id)!.reel, assess.remedial, assess.questions));
    }
  }
}

function record(db: Db, at: number, taskId: string, outcome: Setback["outcome"], reasons: string[]) {
  db.prepare("INSERT INTO log VALUES (?, ?, ?, ?)").run(at, taskId, outcome, JSON.stringify(reasons));
}

/** The author keeps the task, with a fresh lease, so it can correct itself and submit again at once. */
function reject(db: Db, now: number, t: Task, all: string[], value: unknown): SubmitResult {
  const errors = all.length > MAX_ERRORS ? [...all.slice(0, MAX_ERRORS), `...and ${all.length - MAX_ERRORS} more.`] : all;
  const failures = t.failures + 1;
  const final = failures >= MAX_ATTEMPTS;
  update(db, t.id, { state: final ? "needs_review" : "leased", lease_until: now + LEASE_MS, failures, errors: JSON.stringify(errors), draft: JSON.stringify(value ?? null) });
  record(db, now, t.id, final ? "needs_review" : "rejected", errors);
  if (!final) return { status: "rejected", errors, attemptsLeft: MAX_ATTEMPTS - failures };
  refresh(db);
  return { status: "needs_review", errors };
}

/** The checker found faults: whoever owns them gets the reasons, and everything after them runs again. */
function sendBack(db: Db, now: number, t: Task, tasks: Task[], failed: Result<"verify">["verdicts"], payload: string): SubmitResult {
  const reasons = failed.map((v) => `${v.target}: ${v.reason}`);
  const final = t.rounds >= MAX_VERIFY_ROUNDS;
  record(db, now, t.id, final ? "needs_review" : "sent_back", reasons);
  if (final) {
    update(db, t.id, { state: "needs_review", errors: JSON.stringify(reasons), draft: payload });
    refresh(db);
    return { status: "needs_review", errors: reasons };
  }
  const coreId = accepted(tasks, "lesson", t.concept_id)!.reel.id;
  const isCore = (target: string) => new RegExp(`^(claim|scene):${coreId}:`).test(target);
  const forLesson = reasons.filter(isCore);
  const forAssess = reasons.filter((r) => !isCore(r));
  if (forLesson.length) {
    reopenTask(db, tasks.find((x) => x.id === `lesson:${t.concept_id}`)!, forLesson);
    forAssess.push("The core reel was sent back too. Check that the questions and the remedial reel still fit the new version.");
  }
  reopenTask(db, tasks.find((x) => x.id === `assess:${t.concept_id}`)!, forAssess);
  update(db, t.id, { state: "blocked", rounds: t.rounds + 1, failures: 0, result: null, draft: payload, errors: JSON.stringify(reasons.map((r) => `Failed last round, check it was fixed. ${r}`)) });
  return { status: "sent_back", next: refresh(db) };
}

const reopenTask = (db: Db, t: Task, reasons: string[]) =>
  update(db, t.id, { state: "blocked", failures: 0, errors: JSON.stringify(reasons), draft: t.result ?? t.draft, result: null });

// ---------------------------------------------------------------- planning and reopening

/** Units without teachable objectives get no task, so a missing objective can never become a concept. */
function planUnits(db: Db) {
  const { units, objectives } = loadPlan(db);
  for (const u of units) if (objectives.some((o) => o.unitId === u.id && o.status !== "missing")) addTask(db, "concepts", u.id, null, u.order, -1);
}

function planConcepts(db: Db, t: Task) {
  const own = loadPlan(db).concepts.filter((c) => c.unitId === t.unit_id);
  own.forEach((c, i) => {
    for (const stage of ["lesson", "assess", "verify"] as const) addTask(db, stage, t.unit_id, c.id, t.unit_ord, i);
  });
}

export function reopen(db: Db, taskId: string, feedback: string): void {
  tx(db, () => {
    const tasks = loadTasks(db);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new SkrollError("unknown_task", `There is no task "${taskId}".`, "The course status lists the tasks.");
    if (t.state !== "accepted" && t.state !== "needs_review") throw new SkrollError("not_reopenable", `Task "${taskId}" is ${t.state}, so there is nothing to reopen.`, "Only accepted tasks and tasks that need review can be reopened.");
    reopenTask(db, t, feedback.trim() ? [`Reviewer: ${feedback.trim()}`] : []);
    // A replaced plan throws away what was built on it. Other units stay: validation keeps their prerequisites alive.
    if (t.stage === "outline") db.exec("DELETE FROM tasks WHERE stage <> 'outline'");
    if (t.stage === "concepts") db.prepare("DELETE FROM tasks WHERE unit_id = ? AND stage <> 'concepts'").run(t.unit_id);
    for (const x of tasks) {
      if (!t.concept_id || x.concept_id !== t.concept_id) continue;
      if (x.stage === "verify") update(db, x.id, { state: "blocked", rounds: 0, failures: 0, result: null, ...(x.id === t.id ? {} : { errors: "[]", draft: null }) });
      else if (t.stage === "lesson" && x.stage === "assess") reopenTask(db, x, ["The core reel changed. Check that the questions and the remedial reel still fit the new version."]);
    }
    refresh(db);
  });
}

/** After a re-ingest, sends back lessons whose quotes no longer exist in the changed files. */
export function reopenStale(db: Db): void {
  for (const { id, stage } of loadTasks(db)) {
    if (stage !== "lesson" && stage !== "assess") continue;
    const t = loadTasks(db).find((x) => x.id === id)!;
    if (t.state !== "accepted") continue;
    const lost = citations(JSON.parse(t.result!)).filter((c) => !quoteFound(c.quote, getChunk(db, c.chunkId)?.text ?? ""));
    if (lost.length) reopen(db, id, `The course files changed. These quotes are gone: ${lost.map((c) => `"${c.quote}" (${c.chunkId})`).join("; ")}`.slice(0, 2000));
  }
}

// ---------------------------------------------------------------- reporting

const settledState = (t: Task, now: number): TaskStatus => (t.state === "leased" && t.lease_until <= now ? "ready" : t.state);

export function progress(db: Db, now: number): Pick<CourseStatus, "tasks" | "playableUnits" | "missingObjectives"> {
  const tasks = loadTasks(db);
  const counts = Object.fromEntries(STAGES.map((s) => [s, { blocked: 0, ready: 0, leased: 0, accepted: 0, needs_review: 0 }])) as CourseStatus["tasks"];
  for (const t of tasks) counts[t.stage][settledState(t, now)]++;
  const { units, objectives } = loadPlan(db, tasks);
  return {
    tasks: counts,
    playableUnits: units.filter((u) => unitSettled(tasks, u.id) && tasks.some((t) => t.unit_id === u.id && t.stage === "verify" && t.state === "accepted")).map((u) => u.id),
    missingObjectives: objectives.filter((o) => o.status === "missing").map(({ id, text }) => ({ id, text })),
  };
}

export function planReport(db: Db, now: number, courseTitle: string): CoursePlan {
  const tasks = loadTasks(db);
  return { title: courseTitle, ...loadPlan(db, tasks), tasks: tasks.map((t) => ({ taskId: t.id, stage: t.stage, subject: t.concept_id ?? t.unit_id, status: settledState(t, now), errors: JSON.parse(t.errors) })) };
}

export const history = (db: Db): Setback[] =>
  (db.prepare("SELECT at, task_id AS taskId, outcome, reasons FROM log ORDER BY rowid").all() as unknown as (Omit<Setback, "reasons"> & { reasons: string })[]).map((r) => ({ ...r, reasons: JSON.parse(r.reasons) }));
