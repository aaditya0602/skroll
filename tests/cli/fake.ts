import { writeFileSync } from "node:fs";
import { type Engine, SkrollError } from "../../src/engine/api.ts";

/** In-memory Engine. `calls` records what the entry points passed through. */
export function fakeEngine(dir?: string) {
  const calls: unknown[][] = [];
  const log = (...c: unknown[]) => void calls.push(c);
  const known = (courseId: string) => {
    if (courseId !== "demo") throw new SkrollError("no_course", `No course ${courseId}.`, "Run: skroll list");
  };
  const counts = { blocked: 0, ready: 1, leased: 0, accepted: 0, needs_review: 0 };
  const doc = { docId: "d1", title: "Syllabus", path: "syllabus.md", type: "md" as const, pages: 1, chunks: 2, status: "ok" as const };
  const coverage = { objectives: 1, supported: 1, taught: 1, practiced: 1, missing: [] };
  const engine: Engine = {
    async createCourse(o) {
      log("create", o);
      return { courseId: "demo", docs: [doc] };
    },
    listCourses: () => [{ courseId: "demo", title: "Demo", version: 1 }],
    status(c) {
      known(c);
      return { courseId: c, title: "Demo", version: 1, docs: [doc], tasks: { outline: counts, concepts: counts, lesson: counts, assess: counts, verify: counts }, playableUnits: ["u1"], missingObjectives: [] };
    },
    plan(c) {
      known(c);
      return {
        title: "Demo",
        units: [{ id: "u1", title: "Memory", order: 0 }],
        objectives: [
          { id: "o1", unitId: "u1", text: "Explain malloc", evidence: [], status: "supported" },
          { id: "o2", unitId: "u1", text: "Explain swapping", evidence: [], status: "missing" },
        ],
        concepts: [{ id: "c2", unitId: "u1", objectiveIds: ["o1"], title: "Free lists", summary: "s", prerequisites: ["c1"], evidence: [], difficulty: 1 }],
        dates: [{ label: "Final quiz", date: "2027-02-23", kind: "exam", evidence: [] }],
        tasks: [
          { taskId: "outline", stage: "outline", subject: null, status: "accepted", errors: [] },
          { taskId: "concepts:u1", stage: "concepts", subject: "u1", status: "accepted", errors: [] },
          { taskId: "lesson:c2", stage: "lesson", subject: "c2", status: "needs_review", errors: ["quote not found"] },
        ],
      };
    },
    history(c) {
      known(c);
      return [{ at: 1, taskId: "verify:c2", outcome: "sent_back", reasons: ["question:q1: two right answers"] }];
    },
    buildDir(c) {
      known(c);
      if (!dir) throw new SkrollError("not_built", "Not built.", `Run: skroll build ${c}`);
      return dir;
    },
    search(c, q, limit) {
      known(c);
      log("search", q, limit);
      return [{ chunkId: "c1", docTitle: "Syllabus", locator: "page 1", text: "heaps", score: 1 }];
    },
    nextTasks(c, max, unit, stage) {
      known(c);
      log("next", max, unit, stage);
      return [{ taskId: "outline", stage: "outline", attempt: 1, instructions: "i", input: {}, evidence: [], repair: [] }];
    },
    submit(c, t, r) {
      known(c);
      log("submit", t, r);
      if (t === "verify:c2") return { status: "sent_back", next: 1 };
      return t === "bad" ? { status: "rejected", errors: ["quote not found"], attemptsLeft: 1 } : { status: "accepted", next: 2 };
    },
    reopen(c, t, f) {
      known(c);
      log("reopen", t, f);
    },
    async updateCourse(c, o) {
      known(c);
      log("update", o);
      return { added: ["l4.pdf"], changed: [], removed: [], exclude: o?.exclude ?? ["exams"], reopened: ["lesson:c2"], planning: true };
    },
    fix(c, id, note) {
      known(c);
      log("fix", id, note);
      return "lesson:c2";
    },
    async build(c, o) {
      known(c);
      log("build", o);
      return { version: 1, dir: "x", reels: 1, minutes: 2, coverage, warnings: ["careful"] };
    },
    async exportHtml(c, out) {
      known(c);
      log("export", out);
      if (out) writeFileSync(out, "<!doctype html>");
      return out ?? "default.html";
    },
    bundle(c) {
      known(c);
      // Only the fields the entry points touch.
      return { title: "Demo", units: [], objectives: [], concepts: [], reels: [{ id: "r1", audio: "audio/r1.mp3" }, { id: "r2" }] } as never;
    },
    close: () => log("close"),
  };
  return { engine, calls };
}
