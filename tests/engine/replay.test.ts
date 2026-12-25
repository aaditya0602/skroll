/** The whole pipeline on the demo course, with the hand-written answers standing in for the model. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { answer, answerFor, demoAt, demoCourse, drive, fakeVoice, testEngine } from "./helpers.ts";

const CONCEPTS = ["linear-vs-binary", "sorted-invariant", "hash-collisions", "loss-functions", "gradient-descent", "learning-rate"];

it("goes from a folder to a finished build", async () => {
  const voice = fakeVoice();
  const { engine, courseId, done } = await demoAt(undefined, { voice });
  expect(done.map((p) => p.stage).slice(0, 5)).toEqual(["outline", "concepts", "lesson", "assess", "verify"]);
  expect(done).toHaveLength(1 + 2 + 6 * 3);
  const status = engine.status(courseId);
  expect(status.playableUnits).toEqual(["u-search", "u-learning"]);
  expect(status.missingObjectives.map((o) => o.id)).toEqual(["o-ann"]);

  const built = await engine.build(courseId);
  expect(built).toMatchObject({ version: 1, reels: 12, warnings: [] });
  const bundle = engine.bundle(courseId);
  expect(bundle.concepts.map((c) => c.id).sort()).toEqual([...CONCEPTS].sort());
  expect(bundle.coverage).toMatchObject({ missing: ["o-ann"], taught: bundle.coverage.supported });
  expect(voice.spoken).toHaveLength(12);
  for (const r of bundle.reels) expect(existsSync(join(built.dir, r.audio!))).toBe(true);
});

it("rejects the bad samples for the right reason", async () => {
  const { engine } = testEngine();
  const { courseId } = await engine.createCourse({ folder: demoCourse(), title: "Demo" });
  const bad = (name: string, taskId: string) => engine.submit(courseId, taskId, answer(engine, courseId, `bad/${name}`, "lecture-1-search#h-linear-search"));

  drive(engine, courseId, (p) => p.stage === "concepts");
  const cycle = bad("concepts-prerequisite-cycle", "concepts:u-search");
  expect(cycle).toMatchObject({ status: "rejected", errors: [expect.stringMatching(/cycle: .*linear-vs-binary.* -> /)] });

  engine.submit(courseId, "concepts:u-search", answerFor(engine, courseId, "concepts:u-search"));
  const quote = bad("lesson-quote-not-in-source", "lesson:linear-vs-binary");
  expect(quote).toMatchObject({ status: "rejected", errors: [expect.stringContaining("is not in chunk")] });

  engine.submit(courseId, "lesson:linear-vs-binary", answerFor(engine, courseId, "lesson:linear-vs-binary"));
  const key = bad("assess-unknown-answer-id", "assess:linear-vs-binary");
  expect(key.status).toBe("rejected");
  expect((key as { errors: string[] }).errors.join()).toMatch(/the answer refers to choice ".*", which does not exist/);
});

it("sends a lesson back when the checker finds a fault, then finishes", async () => {
  const { engine, courseId, packet } = await demoAt("verify");
  const verdicts = answerFor(engine, courseId, packet.taskId);
  const concept = packet.taskId.slice("verify:".length);
  verdicts.verdicts.find((v: any) => v.target.startsWith("scene:") && v.target.includes("-core:")).ok = false;
  expect(engine.submit(courseId, packet.taskId, verdicts).status).toBe("sent_back");

  const [again] = engine.nextTasks(courseId);
  expect(again).toMatchObject({ taskId: `lesson:${concept}`, attempt: 1, repair: [expect.stringMatching(/^scene:.*-core:/)] });
  expect(again!.input).toHaveProperty("previousDraft.reel.id");
  engine.submit(courseId, again!.taskId, answerFor(engine, courseId, again!.taskId));
  drive(engine, courseId);
  expect(engine.status(courseId).tasks.verify.accepted).toBe(6);
});
