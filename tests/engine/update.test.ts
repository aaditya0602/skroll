/** A course that is already finished, and then the files change. */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Engine } from "../../src/engine/api.ts";
import { answer, answerFor, demoCourse, drive, testEngine } from "./helpers.ts";

const LECTURE = "# Skip lists\nA skip list is a linked list with express lanes, so a search can skip most of the elements.\n";
const LINE = "A skip list is a linked list with express lanes, so a search can skip most of the elements.";

async function finished() {
  const { engine, home } = testEngine();
  const folder = demoCourse();
  const { courseId } = await engine.createCourse({ folder, title: "Demo", exclude: ["old exams"] });
  drive(engine, courseId);
  return { engine, home, folder, courseId, add: (name: string, body: string) => writeFileSync(join(folder, name), body) };
}
const statusOf = (engine: Engine, c: string, taskId: string) => engine.plan(c).tasks.find((t) => t.taskId === taskId)?.status;
const evidence = (engine: Engine, c: string) => [{ chunkId: engine.search(c, "skip list express lanes")[0]!.chunkId, quote: LINE }];
const objective = (engine: Engine, c: string) => ({ id: "o-skip", unitId: "u-search", text: "Explain how a skip list avoids visiting every element.", status: "supported", evidence: evidence(engine, c) });
const concept = (engine: Engine, c: string) => ({ id: "skip-lists", unitId: "u-search", objectiveIds: ["o-skip"], title: "Skip lists", summary: "Express lanes over a linked list let a search skip.", prerequisites: ["linear-vs-binary"], evidence: evidence(engine, c), difficulty: 2 });
describe("a new lecture", () => {
  it("adds to the plan and leaves every finished lesson alone", async () => {
    const { engine, courseId, add } = await finished();
    await engine.build(courseId);
    const before = engine.plan(courseId);
    add("lecture-4-skip-lists.md", LECTURE);

    expect(await engine.updateCourse(courseId, { dryRun: true })).toEqual({ added: ["lecture-4-skip-lists.md"], changed: [], removed: [], exclude: ["old exams"], reopened: [], planning: true });
    expect(engine.nextTasks(courseId)).toEqual([]);
    expect(await engine.updateCourse(courseId)).toMatchObject({ added: ["lecture-4-skip-lists.md"], reopened: [], planning: true });
    // The plan and the finished units stay usable while the planner works.
    expect(engine.plan(courseId).concepts).toEqual(before.concepts);
    expect(engine.status(courseId)).toMatchObject({ playableUnits: ["u-search", "u-learning"], tasks: { verify: { accepted: 6 } } });

    const [outline, ...others] = engine.nextTasks(courseId, 5);
    expect(others).toEqual([]);
    expect(outline).toMatchObject({ taskId: "outline", input: { newDocuments: [{ title: "lecture-4-skip-lists" }], units: before.units }, repair: [] });
    expect(outline!.instructions).toContain("it is an extension");
    expect(outline!.evidence.map((e) => e.docTitle)).toEqual(["lecture-4-skip-lists"]);

    const taken = { ...objective(engine, courseId), id: "o-hashing" };
    expect(engine.submit(courseId, "outline", { title: "x", units: [], objectives: [taken] })).toMatchObject({ status: "rejected", errors: [expect.stringContaining("already belongs to")] });
    const more = { title: "x", units: [], objectives: [objective(engine, courseId)] };
    expect(engine.submit(courseId, "outline", more)).toEqual({ status: "accepted", next: 1 });
    expect(engine.submit(courseId, "outline", more)).toEqual({ status: "accepted", next: 1 }); // delivered twice
    expect(engine.plan(courseId).objectives).toEqual([...before.objectives, more.objectives[0]]);

    const [plan] = engine.nextTasks(courseId);
    expect(plan).toMatchObject({ taskId: "concepts:u-search", input: { objectives: [{ id: "o-skip" }] } });
    expect((plan!.input as { earlierConcepts: { id: string }[] }).earlierConcepts.map((c) => c.id)).toContain("hash-collisions");
    expect(engine.submit(courseId, "concepts:u-search", { concepts: [{ ...concept(engine, courseId), id: "hash-collisions" }] })).toMatchObject({ status: "rejected", errors: [expect.stringContaining("already used")] });
    expect(engine.submit(courseId, "concepts:u-search", { concepts: [concept(engine, courseId)] })).toEqual({ status: "accepted", next: 1 });

    expect(engine.nextTasks(courseId, 9).map((p) => p.taskId)).toEqual(["lesson:skip-lists"]);
    expect(engine.status(courseId)).toMatchObject({ playableUnits: ["u-learning"], tasks: { verify: { accepted: 6, blocked: 1 } } });
    // Everything that was finished can still be built, unchanged since the first version.
    const built = await engine.build(courseId);
    expect(built).toMatchObject({ version: 2, reels: 12, warnings: [] });
    expect(new Set(engine.bundle(courseId).reels.map((r) => r.since))).toEqual(new Set([1]));
  });

  it("may teach nothing new, or fill a gap the syllabus had", async () => {
    const { engine, courseId, add } = await finished();
    add("homework.md", "# Homework 9\nPractise binary search on the lists from class, then hand in your traces.");
    await engine.updateCourse(courseId);
    engine.nextTasks(courseId);
    expect(engine.submit(courseId, "outline", { title: "x", units: [], objectives: [] })).toEqual({ status: "accepted", next: 0 });

    add("lecture-5.md", "# Nearest neighbours\nApproximate nearest neighbour search trades a little accuracy for a lot of speed.");
    await engine.updateCourse(courseId);
    const [p] = engine.nextTasks(courseId);
    expect(p!.evidence.map((e) => e.docTitle)).toEqual(["lecture-5"]); // homework 9 was dealt with
    const gap = engine.plan(courseId).objectives.find((o) => o.id === "o-ann")!;
    const quote = "Approximate nearest neighbour search trades a little accuracy for a lot of speed.";
    engine.submit(courseId, "outline", { title: "x", units: [], objectives: [{ ...gap, status: "supported", evidence: [{ chunkId: p!.evidence[0]!.chunkId, quote }] }] });
    expect(engine.status(courseId).missingObjectives).toEqual([]);
    expect(engine.nextTasks(courseId)[0]).toMatchObject({ taskId: "concepts:u-search", input: { objectives: [{ id: "o-ann" }] } });
  });

  it("does not lose lessons when the extension fails or the plan is changed again", async () => {
    const { engine, courseId, add } = await finished();
    add("lecture-4-skip-lists.md", LECTURE);
    await engine.updateCourse(courseId);
    for (let i = 0; i < 3; i++) engine.submit(courseId, engine.nextTasks(courseId)[0]?.taskId ?? "outline", { nonsense: i });
    expect(statusOf(engine, courseId, "outline")).toBe("needs_review");
    engine.reopen(courseId, "outline", "Look again.");
    expect(engine.nextTasks(courseId)[0]).toMatchObject({ taskId: "outline", repair: ["Reviewer: Look again."] });
    engine.submit(courseId, "outline", { title: "x", units: [], objectives: [objective(engine, courseId)] });

    // The learner does not want the addition after all. A full new outline without it keeps all six lessons.
    engine.reopen(courseId, "outline", "Leave skip lists out.");
    engine.nextTasks(courseId);
    expect(engine.submit(courseId, "outline", answerFor(engine, courseId, "outline"))).toEqual({ status: "accepted", next: 0 });
    expect(engine.status(courseId).tasks).toMatchObject({ concepts: { accepted: 2 }, verify: { accepted: 6 } });
  });
});

describe("a new plan for a unit", () => {
  it("only redoes the concepts that changed", async () => {
    const { engine, courseId } = await finished();
    engine.reopen(courseId, "concepts:u-search", "Say more about collisions.");
    engine.nextTasks(courseId);
    const plan = answerFor(engine, courseId, "concepts:u-search");
    plan.concepts.find((c: { id: string }) => c.id === "hash-collisions").summary = "Two keys can want the same slot, and a table needs a rule for that.";
    engine.submit(courseId, "concepts:u-search", plan);
    expect(engine.status(courseId).tasks.verify).toMatchObject({ accepted: 5, blocked: 1 });
    expect(statusOf(engine, courseId, "lesson:hash-collisions")).toBe("ready");
  });
});

describe("changed files", () => {
  it("follow a quote to the page it moved to, and to a renamed file", async () => {
    const { engine, courseId, folder } = await finished();
    const file = join(folder, "lecture-1-search.md"), text = readFileSync(file, "utf8");
    renameSync(file, join(folder, "week-1-search.md"));
    expect(await engine.updateCourse(courseId)).toMatchObject({ added: ["week-1-search.md"], removed: ["lecture-1-search.md"], reopened: [], planning: false });
    writeFileSync(join(folder, "week-1-search.md"), text.replaceAll(/^(#+) /gm, "$1 Part: "));
    expect((await engine.updateCourse(courseId)).reopened).toEqual([]);
    expect(engine.status(courseId).tasks.verify.accepted).toBe(6);
    await engine.build(courseId);
    const bundle = engine.bundle(courseId), known = new Set(bundle.sources.map((s) => s.chunkId));
    for (const r of bundle.reels) for (const c of r.claims) for (const e of c.evidence) expect(known).toContain(e.chunkId);
  });

  it("send back only the lessons that lost a quote, and keep the old version playable", async () => {
    const { engine, courseId, folder } = await finished();
    await engine.build(courseId);
    rmSync(join(folder, "lecture-2-hashing.pptx"));
    const { reopened } = await engine.updateCourse(courseId);
    expect(reopened).toEqual(["lesson:hash-collisions"]);
    const built = await engine.build(courseId);
    expect(built).toMatchObject({ reels: 12, warnings: [expect.stringContaining("previous version")] });
  });

  it("stop at a file that cannot be read any more, without touching anything", async () => {
    const { engine, courseId, add } = await finished();
    add("lecture-2-hashing.pptx", "not a presentation");
    await expect(engine.updateCourse(courseId)).rejects.toMatchObject({ code: "unreadable" });
    expect(engine.status(courseId).tasks.verify.accepted).toBe(6);
  });

  it("never bring back files that were left out", async () => {
    const { engine, home, courseId, folder, add } = await finished();
    mkdirSync(join(folder, "Old Exams"));
    add("Old Exams/2024.md", "# Exam 2024\nAnswer all the questions on this sheet.");
    expect((await engine.updateCourse(courseId)).added).toEqual([]);
    expect((await engine.createCourse({ folder, title: "Demo" })).docs.map((d) => d.path)).not.toContain("Old Exams/2024.md");
    // A course from before exclusions were remembered has to be asked about them.
    engine.close();
    const db = new DatabaseSync(join(home, courseId, "skroll.db"));
    db.exec("DELETE FROM meta WHERE key = 'exclude'");
    db.close();
    const again = testEngine({ home }).engine;
    rmSync(join(folder, "Old Exams/2024.md"));
    expect(await again.updateCourse(courseId)).toMatchObject({ added: [], changed: [] }); // nothing new, nothing to ask
    add("Old Exams/2024.md", "# Exam 2024\nAnswer all the questions on this sheet.");
    expect((await again.updateCourse(courseId, { dryRun: true })).added).toEqual(["Old Exams/2024.md"]);
    await expect(again.updateCourse(courseId)).rejects.toMatchObject({ code: "exclude_unknown" });
    expect(await again.updateCourse(courseId, { exclude: ["old exams"] })).toMatchObject({ added: [], exclude: ["old exams"] });
    expect((await again.updateCourse(courseId)).added).toEqual([]);
  });
});

describe("fixing one lesson", () => {
  it("rewrites it, tells the checker why, and builds the old version until then", async () => {
    const { engine, courseId } = await finished();
    await engine.build(courseId);
    const { reels, questions } = engine.bundle(courseId);
    const reel = reels.find((r) => r.conceptId === "hash-collisions" && r.role === "core")!;
    expect(engine.fix(courseId, reel.id, "Scene 2. The arrow is backwards.")).toBe("lesson:hash-collisions");
    expect(engine.fix(courseId, reel.id, "Scene 3 too.")).toBe("lesson:hash-collisions");
    expect(engine.status(courseId).tasks.verify.accepted).toBe(5);
    expect(await engine.build(courseId)).toMatchObject({ reels: 12, warnings: [expect.stringContaining("previous version")] });

    const [p] = engine.nextTasks(courseId);
    expect(p).toMatchObject({ taskId: "lesson:hash-collisions", repair: [expect.stringContaining("arrow is backwards"), expect.stringContaining("Scene 3 too")] });
    expect(() => engine.fix(courseId, reel.id, "And this.")).toThrow(expect.objectContaining({ code: "busy" }));
    const better = answerFor(engine, courseId, p!.taskId);
    better.reel.title = "A better title";
    engine.submit(courseId, p!.taskId, better);
    const assess = engine.nextTasks(courseId)[0]!;
    engine.submit(courseId, assess.taskId, answerFor(engine, courseId, assess.taskId));
    const verify = engine.nextTasks(courseId)[0]!;
    expect(verify.repair).toEqual([expect.stringContaining("arrow is backwards")]);
    engine.submit(courseId, verify.taskId, answerFor(engine, courseId, verify.taskId));

    const built = await engine.build(courseId);
    expect(built).toMatchObject({ version: 3, reels: 12, warnings: [] });
    expect(engine.bundle(courseId).reels.filter((r) => r.since === 3).map((r) => r.title)).toEqual(["A better title"]);
    // A question is the quiz writer's job.
    expect(engine.fix(courseId, questions[0]!.id, "Two answers are right.")).toBe(`assess:${questions[0]!.conceptId}`);
    expect(() => engine.fix(courseId, "nope", "x")).toThrow(expect.objectContaining({ code: "unknown_lesson" }));
  });
});

it("keeps the dates the syllabus states", async () => {
  const { engine, courseId } = await finished();
  await engine.build(courseId);
  expect(engine.bundle(courseId).dates!.map((d) => [d.date, d.kind])).toEqual([["2027-01-26", "assignment"], ["2027-02-23", "exam"]]);
  engine.reopen(courseId, "outline", "");
  engine.nextTasks(courseId);
  const wrong = answerFor(engine, courseId, "outline");
  wrong.dates[1].date = "2027-02-24";
  expect(engine.submit(courseId, "outline", wrong)).toMatchObject({ status: "rejected", errors: [expect.stringContaining("does not contain the day 24")] });
});
