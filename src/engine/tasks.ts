/** The task queue. States and order are described in docs/ARCHITECTURE.md. */
import { STAGES, type Concept, type Question, type ReelDraft, type Stage } from "../schema/index.ts";
import { SkrollError, type CoursePlan, type CourseStatus, type Setback, type SubmitResult, type TaskPacket, type TaskStatus } from "./api.ts";
import { citations, citedEvidence, documentListing, lessonEvidence, newEvidence, outlineEvidence, unitEvidence } from "./evidence.ts";
import { topoSort } from "./graph.ts";
import { instructions } from "./prompts.ts";
import { allChunks, getChunk, getMeta, setMeta, tx, type Db } from "./store.ts";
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
  /** The accepted result. An open outline or concepts task that still has one is being extended: that plan stays in force meanwhile. */
  result: string | null;
}

const loadTasks = (db: Db) => db.prepare("SELECT * FROM tasks ORDER BY unit_ord, concept_ord, CASE stage WHEN 'outline' THEN 0 WHEN 'concepts' THEN 1 WHEN 'lesson' THEN 2 WHEN 'assess' THEN 3 ELSE 4 END").all() as unknown as Task[];

const oldTasks = (db: Db) => db.prepare("SELECT * FROM old_tasks").all() as unknown as Task[];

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

const planned = <S extends "outline" | "concepts">(tasks: Task[], stage: S, subject: string | null = null): Result<S> | undefined => {
  const t = tasks.find((x) => x.stage === stage && x.result && x.unit_id === subject);
  return t && (JSON.parse(t.result!) as Result<S>);
};

/** Everything planned so far, read from the task results. */
export function loadPlan(db: Db, tasks = loadTasks(db)) {
  const outline = planned(tasks, "outline");
  const units = [...(outline?.units ?? [])].sort((a, b) => a.order - b.order);
  const concepts = topoSort(units.flatMap((u) => planned(tasks, "concepts", u.id)?.concepts ?? []), units);
  return { units, objectives: outline?.objectives ?? [], concepts, dates: outline?.dates ?? [] };
}

export interface Lesson {
  concept: Concept;
  core: ReelDraft;
  remedial: ReelDraft;
  questions: Question[];
  /** A new version is being written. This is the last one that passed. */
  outdated: boolean;
}
/** Lessons that passed the checker, in plan order. */
export function verifiedLessons(db: Db, concepts: Concept[]): Lesson[] {
  const now = loadTasks(db), before = oldTasks(db);
  return concepts.flatMap((concept) => {
    const from = (tasks: Task[], outdated: boolean): Lesson[] => {
      const lesson = accepted(tasks, "lesson", concept.id);
      const assess = accepted(tasks, "assess", concept.id);
      return lesson && assess && accepted(tasks, "verify", concept.id) ? [{ concept, core: lesson.reel, remedial: assess.remedial, questions: assess.questions, outdated }] : [];
    };
    const current = from(now, false);
    return current.length ? current : from(before, true);
  });
}

// ---------------------------------------------------------------- readiness

/** A unit is settled when nothing in it can still move without a person: done, or parked for review. */
function unitSettled(tasks: Task[], unitId: string): boolean {
  const own = tasks.filter((t) => t.unit_id === unitId);
  const plan = own.find((t) => t.stage === "concepts");
  if (!plan?.result) return plan?.state === "needs_review";
  return own.filter((t) => t.stage === "verify").every((v) => v.state === "accepted" || own.some((t) => t.concept_id === v.concept_id && t.state === "needs_review"));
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

  const extending = t.result !== null;

  const work = (): Pick<TaskPacket, "evidence"> & { input: object } => {
    if (t.stage === "outline" && extending) {
      const fresh = freshChunks(db);
      return {
        input: { newDocuments: documentListing(db, new Set(fresh.flatMap((id) => getChunk(db, id)?.docId ?? []))), units, objectives: objectives.map(({ id, unitId, text, status }) => ({ id, unitId, text, status })) },
        evidence: newEvidence(db, fresh),
      };
    }
    if (t.stage === "outline") return { input: { documents: documentListing(db) }, evidence: outlineEvidence(db) };
    if (t.stage === "concepts") {
      const own = objectives.filter((o) => o.unitId === t.unit_id && o.status !== "missing" && !(extending && covered(o.id, concepts)));
      const evidence = unitEvidence(db, own);
      const docs = new Set(evidence.map((h) => getChunk(db, h.chunkId)!.docId));
      const earlier = concepts.filter((c) => units.find((u) => u.id === c.unitId)!.order <= unit!.order).map(brief);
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
    instructions: instructions(t.stage, extending),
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
      if (payload && (payload === t.result || payload === t.draft)) return { status: "accepted", next: refresh(db) };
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
    const extended = t.result && extend(t, JSON.parse(t.result), (parsed as { data: unknown }).data);
    update(db, t.id, { state: "accepted", result: extended ? JSON.stringify(extended) : payload, draft: extended ? payload : null, errors: "[]", failures: 0 });
    if (t.stage === "verify") db.prepare("DELETE FROM old_tasks WHERE concept_id = ?").run(t.concept_id);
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

const covered = (objectiveId: string, concepts: Concept[]) => concepts.some((c) => c.objectiveIds.includes(objectiveId));

/** Units without teachable objectives get no task, so a missing objective can never become a concept. */
function planUnits(db: Db) {
  const { units, objectives } = loadPlan(db);
  const before = planned(oldTasks(db), "outline");
  for (const u of units) {
    const own = objectives.filter((o) => o.unitId === u.id);
    if (!own.some((o) => o.status !== "missing")) continue;
    const task = () => loadTasks(db).find((t) => t.stage === "concepts" && t.unit_id === u.id);
    if (!task()) {
      // After a changed outline, a unit keeps its concepts and lessons if everything they teach is still asked for.
      const text = (id: string, list = own) => list.find((o) => o.id === id && o.status !== "missing")?.text;
      const old = planned(oldTasks(db), "concepts", u.id);
      if (old?.concepts.every((c) => c.objectiveIds.every((id) => text(id) !== undefined && text(id) === text(id, before?.objectives)))) {
        db.prepare("INSERT INTO tasks SELECT * FROM old_tasks WHERE unit_id = ?").run(u.id);
        db.prepare("UPDATE tasks SET unit_ord = ? WHERE unit_id = ?").run(u.order, u.id);
        db.prepare("DELETE FROM old_tasks WHERE unit_id = ?").run(u.id);
      } else addTask(db, "concepts", u.id, null, u.order, -1);
    }
    const t = task()!;
    const concepts = planned([t], "concepts", u.id)?.concepts;
    if (!concepts) continue;
    const more = own.some((o) => o.status === "supported" && !covered(o.id, concepts));
    if (more && t.state === "accepted") openForMore(db, t);
    // It was being extended for something the plan no longer asks for.
    if (!more && t.state !== "accepted") update(db, t.id, { state: "accepted", errors: "[]", draft: null });
  }
  db.exec("DELETE FROM old_tasks WHERE stage = 'outline'");
}

function planConcepts(db: Db, t: Task) {
  const { concepts } = loadPlan(db);
  const before = planned(oldTasks(db), "concepts", t.unit_id)?.concepts;
  const has = new Set(loadTasks(db).map((x) => x.concept_id));
  concepts.filter((c) => c.unitId === t.unit_id).forEach((c, i) => {
    if (has.has(c.id)) return;
    // A concept the new plan left alone keeps its lesson.
    if (before?.some((b) => JSON.stringify(b) === JSON.stringify(c))) db.prepare("INSERT INTO tasks SELECT * FROM old_tasks WHERE concept_id = ?").run(c.id);
    else for (const stage of ["lesson", "assess", "verify"] as const) addTask(db, stage, t.unit_id, c.id, t.unit_ord, i);
  });
  if (before) db.prepare("DELETE FROM old_tasks WHERE unit_id = ?").run(t.unit_id);
}

// ---------------------------------------------------------------- extending a plan

const freshChunks = (db: Db): string[] => JSON.parse(getMeta(db, "fresh_chunks") ?? "[]");

const openForMore = (db: Db, t: Task) => update(db, t.id, { state: "blocked", failures: 0, errors: "[]", draft: null });

/** New pages arrived: the planner looks at those and adds to the plan. Before there is a plan, it reads everything anyway. */
export function planMore(db: Db, chunkIds: string[]): boolean {
  const outline = loadTasks(db).find((t) => t.stage === "outline");
  if (!outline?.result || !chunkIds.length) return false;
  const waiting = outline.state === "accepted" ? [] : freshChunks(db);
  setMeta(db, "fresh_chunks", JSON.stringify([...new Set([...waiting, ...chunkIds])].filter((id) => getChunk(db, id))));
  openForMore(db, outline);
  refresh(db);
  return true;
}

/** Adds to an accepted plan. What was there stays word for word, so nothing built on it is lost. */
function extend(t: Task, before: unknown, added: unknown): unknown {
  if (t.stage === "concepts") return { concepts: [before, added].flatMap((r) => (r as Result<"concepts">).concepts) };
  const old = before as Result<"outline">, more = added as Result<"outline">;
  const dates = old.dates ?? [];
  return {
    title: old.title,
    units: [...old.units, ...more.units.filter((u) => !old.units.some((x) => x.id === u.id))],
    objectives: [
      // Material may turn up for an objective that had none.
      ...old.objectives.map((o) => {
        const now = o.status !== "supported" && more.objectives.find((x) => x.id === o.id);
        return now ? { ...o, status: now.status, evidence: now.evidence } : o;
      }),
      ...more.objectives.filter((o) => !old.objectives.some((x) => x.id === o.id)),
    ],
    dates: [...dates, ...more.dates.filter((d) => !dates.some((x) => x.date === d.date && x.kind === d.kind))],
  };
}

export function reopen(db: Db, taskId: string, feedback: string): void {
  tx(db, () => {
    const tasks = loadTasks(db);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new SkrollError("unknown_task", `There is no task "${taskId}".`, "The course status lists the tasks.");
    if (t.state !== "accepted" && t.state !== "needs_review") throw new SkrollError("not_reopenable", `Task "${taskId}" is ${t.state}, so there is nothing to reopen.`, "Only accepted tasks and tasks that need review can be reopened.");
    const note = feedback.trim() ? [`Reviewer: ${feedback.trim()}`] : [];
    if (t.state === "needs_review" && t.result) {
      // Only the extension failed. The plan it extends is fine.
      update(db, t.id, { state: "blocked", failures: 0, errors: JSON.stringify(note) });
      return void refresh(db);
    }
    // Set aside what was built on it: the planner may leave most of it alone, and a lesson stays playable until its new version passes.
    if (t.stage === "outline" || t.stage === "concepts") {
      if (t.result) db.prepare("INSERT OR REPLACE INTO old_tasks SELECT * FROM tasks WHERE ? IN ('', unit_id)").run(t.unit_id ?? "");
    } else if (accepted(tasks, "verify", t.concept_id)) db.prepare("INSERT OR REPLACE INTO old_tasks SELECT * FROM tasks WHERE concept_id = ?").run(t.concept_id);
    reopenTask(db, t, note);
    if (t.stage === "outline") db.exec("DELETE FROM tasks WHERE stage <> 'outline'");
    if (t.stage === "concepts") db.prepare("DELETE FROM tasks WHERE unit_id = ? AND stage <> 'concepts'").run(t.unit_id);
    for (const x of tasks) {
      if (!t.concept_id || x.concept_id !== t.concept_id) continue;
      if (x.stage === "verify") update(db, x.id, { state: "blocked", rounds: 0, failures: 0, result: null, ...(x.id === t.id ? {} : { errors: JSON.stringify(note.map((n) => `Reported before this version, check it was dealt with. ${n}`)), draft: null }) });
      else if (t.stage === "lesson" && x.stage === "assess") reopenTask(db, x, ["The core reel changed. Check that the questions and the remedial reel still fit the new version."]);
    }
    refresh(db);
  });
}

/** What the learner reported about a reel or a question goes back to whoever wrote it. Returns the task. */
export function fix(db: Db, id: string, note: string): string {
  const holds = (t: Task) => {
    const r = JSON.parse(t.result ?? t.draft ?? "null");
    return t.stage === "lesson" ? r?.reel?.id === id : t.stage === "assess" && (r?.remedial?.id === id || !!r?.questions?.some?.((q: Question) => q.id === id));
  };
  const t = loadTasks(db).find(holds);
  if (!t) throw new SkrollError("unknown_lesson", `There is no lesson or question "${id}" in this course.`, "Use the id from the report. The course.json of the latest build lists them all.");
  if (t.state === "leased") throw new SkrollError("busy", `"${id}" is being rewritten right now.`, "Report it again once that version is done, if it is still wrong.");
  const said = `About "${id}": ${note.trim()}`;
  if (t.state === "accepted" || t.state === "needs_review") reopen(db, t.id, said);
  else update(db, t.id, { errors: JSON.stringify([...JSON.parse(t.errors), `Reviewer: ${said}`]) });
  return t.id;
}

/** Below this many characters, the same words in another document are likely a coincidence. */
const DISTINCT_QUOTE = 20;

/** After the files were read again: points quotes at the page they moved to, and sends back lessons whose quotes are gone. Returns those tasks. */
export function reopenStale(db: Db): string[] {
  const chunks = allChunks(db);
  const find = ({ chunkId, quote }: { chunkId: string; quote: string }) => {
    const docId = chunkId.slice(0, chunkId.lastIndexOf("#"));
    const hits = chunks.filter((c) => (c.docId === docId || quote.length >= DISTINCT_QUOTE) && quoteFound(quote, c.text));
    return (hits.find((c) => c.docId === docId) ?? hits[0])?.id;
  };
  const reopened: string[] = [];
  for (const table of ["old_tasks", "tasks"]) {
    for (const { id } of db.prepare(`SELECT id FROM ${table} WHERE result IS NOT NULL AND stage <> 'verify' ORDER BY rowid`).all() as { id: string }[]) {
      const t = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as unknown as Task;
      if (!t.result) continue; // reopened a moment ago, together with its lesson
      const result = JSON.parse(t.result);
      const lost = citations(result).filter((c) => !quoteFound(c.quote, getChunk(db, c.chunkId)?.text ?? ""));
      if (!lost.length) continue;
      const gone = lost.filter((c) => {
        const to = find(c);
        if (to) c.chunkId = to; // changes `result`
        return !to;
      });
      db.prepare(`UPDATE ${table} SET result = ? WHERE id = ?`).run(JSON.stringify(result), id);
      if (!gone.length || table === "old_tasks" || t.state !== "accepted" || (t.stage !== "lesson" && t.stage !== "assess")) continue;
      reopen(db, id, `The course files changed. These quotes are gone: ${gone.map((c) => `"${c.quote}" (${c.chunkId})`).join("; ")}`.slice(0, 2000));
      reopened.push(id);
    }
  }
  return reopened;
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
