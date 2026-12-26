import { describe, expect, it } from "vitest";
import { learning } from "../../src/learning/index.ts";
import { dateOf, dayOf, daysBetween } from "../../src/learning/exam.ts";
import type { CourseBundle, Exam, StudyEvent } from "../../src/schema/index.ts";

const MIN = 60_000, D = 24 * 60 * MIN;
/** Ten in the morning where the test runs, so the day never depends on the time zone. */
const NOON = new Date(2027, 1, 1, 10).getTime();
const day = (n: number) => dayOf(dateOf("2027-02-01", n));

/** One-minute lessons in unit u1, except names starting with x, which are in unit u2. */
const course = (ids: string[], prerequisites: Record<string, string[]> = {}) => ({
  courseId: "c", version: 1,
  units: [{ id: "u1", title: "One", order: 0 }, { id: "u2", title: "Two", order: 1 }],
  concepts: ids.map((id) => ({ id, unitId: id.startsWith("x") ? "u2" : "u1", prerequisites: prerequisites[id] ?? [] })),
  reels: ids.flatMap((id) => (["core", "remedial"] as const).map((role) => ({ id: `${id}-${role}`, conceptId: id, role, timeline: { beatStarts: [], totalMs: MIN } }))),
  questions: ids.map((id) => ({ id: `${id}-q`, conceptId: id, type: "truefalse", answer: true })),
}) as unknown as CourseBundle;
let n = 0;
const ev = (at: number, extra: Partial<StudyEvent>): StudyEvent => ({ eventId: `event-${String(++n).padStart(6, "0")}`, courseId: "c", bundleVersion: 1, at: new Date(at).toISOString(), deviceId: "d", kind: "answer", ...extra });
const ans = (id: string, at: number, correct = true) => ev(at, { conceptId: id, questionId: `${id}-q`, correct });
const watch = (id: string, at: number) => ev(at, { kind: "reel-finish", conceptId: id, reelId: `${id}-core` });
const exam = (over: Partial<Exam> = {}): Exam => ({ date: day(5), unitIds: ["u1"], minutes: 20, ...over });
const plan = (b: CourseBundle, events: StudyEvent[] = [], e = exam(), now = NOON) => learning.examPlan(b, events, e, new Date(now));
const letters = "abcdefghij".split("");

describe("exam plan", () => {
  it("counts whole days, also across a change to summer time and a leap day", () => {
    expect(daysBetween("2027-03-01", "2027-04-01")).toBe(31);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect(dayOf(dateOf("2027-12-31", 1))).toBe("2028-01-01");
    expect(plan(course(["a"]), [], exam(), new Date(2027, 1, 1, 23, 59).getTime()).daysLeft).toBe(5);
    expect(plan(course(["a"]), [], exam(), new Date(2027, 1, 2, 0, 1).getTime()).daysLeft).toBe(4);
  });

  it("spreads new lessons evenly and keeps the last day for going over them", () => {
    const { days, leftOver } = plan(course(letters.slice(0, 8)));
    expect(days.map((d) => d.date)).toEqual([0, 1, 2, 3, 4].map(day));
    expect(days.map((d) => d.fresh)).toEqual([["a", "b"], ["c", "d"], ["e", "f"], ["g", "h"], []]);
    expect(new Set(days[4]!.reviews)).toEqual(new Set(letters.slice(0, 8)));
    expect(days[1]!.reviews).toEqual(["a", "b"]); // due after a day
    expect(leftOver).toEqual([]);
  });

  it("never plans more than the time given, and says what is missing and what it would take", () => {
    const b = course(letters);
    const tight = plan(b, [], exam({ date: day(2), minutes: 5 }));
    for (const d of tight.days) expect(d.ms).toBeLessThanOrEqual(5 * MIN);
    expect(tight.leftOver.length).toBeGreaterThan(0);
    expect(tight.days.flatMap((d) => d.fresh).concat(tight.leftOver)).toEqual(letters);
    expect(plan(b, [], exam({ date: day(2), minutes: tight.minutesNeeded! })).leftOver).toEqual([]);
    expect(plan(b, [], exam({ date: day(2), minutes: tight.minutesNeeded! - 5 })).leftOver).not.toEqual([]);
    const many = Array.from({ length: 200 }, (_, i) => `a${i}`);
    expect(plan(course(many), [], exam({ date: day(1), minutes: 5 })).minutesNeeded).toBeNull();
  });

  it("covers the chosen units, and pays once for what they need from another", () => {
    const b = course(["x1", "a", "b"], { a: ["x1"], b: ["x1"] });
    const p = plan(b, [], exam({ date: day(1) }));
    expect(p.scope).toEqual(["a", "b"]);
    expect(p.days[0]).toMatchObject({ fresh: ["a", "b"], ms: 3 * MIN + 2 * 35_000 });
  });

  it("puts repairs first, takes off what was done today and does not deal out extra lessons for it", () => {
    const b = course(letters.slice(0, 8));
    const events = [ans("a", NOON - D, false), watch("b", NOON - 3 * MIN), ans("b", NOON - 2 * MIN)];
    const p = plan(b, events);
    expect(p.days[0]).toMatchObject({ repairs: ["a"], fresh: ["c"] });
    expect(p.minutesToday).toBe(18);
    expect(plan(b, [...events, ans("c", NOON - MIN)]).days[0]!.fresh).toEqual([]);
  });

  it("uses the learner's own pace once there are enough answers", () => {
    const b = course(letters);
    const quick = Array.from({ length: 10 }, (_, i) => ans("a", NOON - 3 * D + i * 10_000));
    expect(plan(b, quick).days[0]!.ms).toBeLessThan(plan(b, quick.slice(0, 3)).days[0]!.ms);
  });

  it("handles the day itself and the days after", () => {
    const b = course(["a"]);
    expect(plan(b, [], exam({ date: day(0) }))).toMatchObject({ daysLeft: 0, days: [{ date: day(0), fresh: ["a"] }] });
    expect(plan(b, [], exam({ date: day(-1) }))).toMatchObject({ daysLeft: -1, days: [], minutesNeeded: null });
  });

  it("takes the latest exam, and none after it was removed", () => {
    const b = course(["a"]);
    const set = [ev(NOON, { kind: "exam", exam: exam({ minutes: 10 }) }), ev(NOON + 1, { kind: "exam", exam: exam({ minutes: 30, unitIds: ["u1", "gone"] }) })];
    expect(learning.currentExam(b, set)).toEqual(exam({ minutes: 30 }));
    expect(learning.currentExam(b, [...set, ev(NOON + 2, { kind: "exam" })])).toBeNull();
    expect(learning.currentExam(b, [ev(NOON, { kind: "exam", exam: exam({ unitIds: ["gone"] }) })])).toBeNull();
  });
});

describe("sessions", () => {
  const show = (b: CourseBundle, events: StudyEvent[], mode: Parameters<typeof learning.planSession>[2]) =>
    learning.planSession(b, events, mode, new Date(NOON)).flatMap((i) => (i.kind === "reel" ? [i.reelId] : i.kind === "question" ? [i.questionId] : []));

  it("does today's share of the plan and no more", () => {
    const b = course([...letters.slice(0, 4), "x1"]);
    const mode = { kind: "exam" as const, unitIds: ["u1"], minutes: 20, fresh: 2, all: false } satisfies Parameters<typeof learning.planSession>[2];
    expect(show(b, [], mode)).toEqual(["a-core", "a-q", "b-core", "b-q"]);
    // Going over everything asks what was missed first, then what was not asked for longest.
    const known = [ans("a", NOON - 3 * MIN), ans("b", NOON - 5 * MIN), ans("x1", NOON - 9 * MIN)];
    expect(show(b, known, { ...mode, fresh: 0, all: true })).toEqual(["b-q", "a-q"]);
  });

  it("plays saved lessons in the order given, however long they are", () => {
    const b = course(letters);
    expect(show(b, [], { kind: "saved", reelIds: ["c-core", "a-remedial", "gone"] })).toEqual(["c-core", "c-q", "a-remedial", "a-q"]);
    expect(show(b, [], { kind: "saved", reelIds: letters.map((id) => `${id}-core`) })).toHaveLength(20);
  });
});

it("an answer to a question that was rewritten since is no evidence any more", () => {
  const b = { ...course(["a"]), questionsSince: { "a-q": 2 } };
  const state = (events: StudyEvent[]) => learning.progress(b, events, new Date(NOON)).get("a");
  expect(state([ans("a", NOON)])).toMatchObject({ state: "seen", attempts: 0 });
  expect(state([ans("a", NOON), { ...ans("a", NOON + 1), bundleVersion: 2 }])).toMatchObject({ state: "practicing", attempts: 1 });
});
