import { describe, expect, it } from "vitest";
import { learning } from "../../src/learning/index.ts";
import type { FeedItem, SessionMode } from "../../src/learning/api.ts";
import type { CourseBundle, Question, StudyEvent } from "../../src/schema/index.ts";

const T0 = Date.parse("2026-01-01T00:00:00Z");
const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const when = (ms: number) => new Date(T0 + ms);

type Spec = [id: string, prerequisites?: string[], unit?: string];
/** Each concept gets a core and a remedial reel and `nq` mcq questions. */
function bundle(specs: Spec[], { nq = 2, reelMs = 60_000 } = {}): CourseBundle {
  const reel = (c: string, role: "core" | "remedial") => ({ id: `${c}-${role}`, conceptId: c, role, timeline: { beatStarts: [], totalMs: reelMs } });
  return {
    courseId: "c",
    concepts: specs.map(([id, prerequisites = [], unitId = "u1"]) => ({ id, prerequisites, unitId })),
    reels: [...specs.map(([id]) => reel(id, "core")), ...specs.map(([id]) => reel(id, "remedial"))],
    questions: specs.flatMap(([c]) =>
      Array.from({ length: nq }, (_, i) => ({
        id: `${c}-q${i + 1}`, conceptId: c, type: "mcq", answer: "r",
        choices: [{ id: "r" }, { id: "w", misconception: `bad ${c} ${i + 1}` }, { id: "x" }],
      })),
    ),
  } as unknown as CourseBundle;
}

let seq = 0;
const ev = (ms: number, extra: Partial<StudyEvent>): StudyEvent => ({
  eventId: `event-${String(++seq).padStart(6, "0")}`, courseId: "c", bundleVersion: 1,
  at: when(ms).toISOString(), deviceId: "d", kind: "answer", ...extra,
});
const ans = (c: string, ms: number, correct: boolean, extra: Partial<StudyEvent> = {}) =>
  ev(ms, { conceptId: c, questionId: `${c}-q1`, correct, ...(!correct && { choiceId: "w" }), ...extra });
const view = (c: string, ms: number) => ev(ms, { kind: "reel-finish", conceptId: c, reelId: `${c}-core` });

const chain = () => bundle([["a"], ["b", ["a"]], ["c", ["b"]]]);
const prog = (events: StudyEvent[], id = "a", b = chain()) => learning.progress(b, events, when(100 * D)).get(id)!;
const plan = (b: CourseBundle, events: StudyEvent[], mode: SessionMode = { kind: "continue" }, ms = 0) =>
  learning.planSession(b, events, mode, when(ms));
const show = (items: FeedItem[]) =>
  items.map((i) => (i.kind === "reel" ? `${i.why}:${i.reelId}` : i.kind === "question" ? `${i.why}:${i.questionId}` : "stop"));

describe("grade", () => {
  const q = (o: object) => o as unknown as Question;
  const choices = [{ id: "a" }, { id: "b", misconception: "B" }, { id: "c", misconception: "C" }];

  it("mcq reports the chosen misconception", () => {
    const m = q({ type: "mcq", choices, answer: "a" });
    expect(learning.grade(m, { type: "mcq", choiceId: "a" })).toEqual({ correct: true });
    expect(learning.grade(m, { type: "mcq", choiceId: "c" })).toEqual({ correct: false, choiceId: "c", misconception: "C" });
  });
  it("multi is set equality and names the first wrong pick", () => {
    const m = q({ type: "multi", choices, answers: ["a"] });
    expect(learning.grade(m, { type: "multi", choiceIds: ["a", "a"] }).correct).toBe(true);
    expect(learning.grade(m, { type: "multi", choiceIds: ["c", "b"] }).choiceId).toBe("b");
    expect(learning.grade(m, { type: "multi", choiceIds: [] })).toEqual({ correct: false });
  });
  it("truefalse and order are exact", () => {
    expect(learning.grade(q({ type: "truefalse", answer: false }), { type: "truefalse", value: false }).correct).toBe(true);
    const o = q({ type: "order", answer: ["x", "y", "z"] });
    expect(learning.grade(o, { type: "order", ids: ["x", "y", "z"] }).correct).toBe(true);
    expect(learning.grade(o, { type: "order", ids: ["y", "x", "z"] }).correct).toBe(false);
    expect(learning.grade(o, { type: "order", ids: ["x", "y"] }).correct).toBe(false);
  });
  it("numeric uses tolerance with float slack", () => {
    const n = q({ type: "numeric", answer: 0.3, tolerance: 0 });
    expect(learning.grade(n, { type: "numeric", value: 0.1 + 0.2 }).correct).toBe(true);
    expect(learning.grade(n, { type: "numeric", value: 0.31 }).correct).toBe(false);
    expect(learning.grade(n, { type: "numeric", value: NaN }).correct).toBe(false);
  });
  it("output ignores trailing space and newline style, not case", () => {
    const o = q({ type: "output", answer: "Hi\nthere" });
    expect(learning.grade(o, { type: "output", value: "Hi  \r\nthere\t\n" }).correct).toBe(true);
    expect(learning.grade(o, { type: "output", value: "hi\nthere" }).correct).toBe(false);
    expect(learning.grade(o, { type: "output", value: " Hi\nthere" }).correct).toBe(false);
  });
  it("match needs every pair on itself", () => {
    const m = q({ type: "match", pairs: [{ id: "p" }, { id: "r" }] });
    expect(learning.grade(m, { type: "match", pairs: { p: "p", r: "r" } }).correct).toBe(true);
    expect(learning.grade(m, { type: "match", pairs: { p: "p" } }).correct).toBe(false);
  });
  it("a mismatched answer type is wrong", () => {
    expect(learning.grade(q({ type: "truefalse", answer: true }), { type: "mcq", choiceId: "a" }).correct).toBe(false);
  });
});

describe("progress", () => {
  const dueIn = (events: StudyEvent[]) => Date.parse(prog(events).dueAt!) - Date.parse(events.at(-1)!.at);

  it("a miss cancels recall until it is shown again after a gap", () => {
    const history = [ans("a", 0, true), ans("a", 20 * H, true), ans("a", 5 * D, false), ans("a", 5 * D + 15 * MIN, true)];
    expect(prog(history).state).toBe("practicing");
    expect(prog([...history, ans("a", 6 * D, true)]).state).toBe("recalled");
  });
  it("guesses never count as recall", () => {
    const history = [ans("a", 0, true), ans("a", 20 * H, true, { confidence: "guess" })];
    expect(prog(history).state).toBe("shaky");
    expect(prog([ans("a", 0, true, { confidence: "guess" }), ans("a", 20 * H, true)]).state).toBe("practicing");
  });
  it("walks new, seen, practicing, recalled, shaky", () => {
    expect(prog([]).state).toBe("new");
    expect(prog([view("a", 0)])).toMatchObject({ state: "seen", dueAt: null });
    expect(prog([ans("a", 0, true)]).state).toBe("practicing");
    expect(prog([ans("a", 0, true), ans("a", 19 * H, true)]).state).toBe("practicing");
    expect(prog([ans("a", 0, true), ans("a", 20 * H, true)]).state).toBe("recalled");
    expect(prog([ans("a", 0, true), ans("a", D, true), ans("a", 2 * D, false)]).state).toBe("shaky");
    expect(prog([ans("a", 0, true, { confidence: "guess" })]).state).toBe("shaky");
  });
  it("schedules 1, 3, 7, 16, 35 days for spaced recalls", () => {
    const events: StudyEvent[] = [];
    let t = 0;
    for (const [i, days] of [1, 3, 7, 16, 35, 35].entries()) {
      events.push(ans("a", t, true));
      expect(prog(events).streak).toBe(i + 1);
      expect(dueIn(events)).toBe(days * D);
      t += days * D;
    }
  });
  it("does not advance on cramming", () => {
    const events = [ans("a", 0, true), ans("a", MIN, true), ans("a", 2 * MIN, true)];
    expect(prog(events)).toMatchObject({ streak: 1, attempts: 3, correct: 3 });
    expect(dueIn(events)).toBe(D);
  });
  it("wrong resets and is due in 10 minutes; a guess is due in a day without advancing", () => {
    const miss = [ans("a", 0, true), ans("a", D, false)];
    expect(prog(miss).streak).toBe(0);
    expect(dueIn(miss)).toBe(10 * MIN);
    expect(prog([...miss, ans("a", D + MIN, true)]).streak).toBe(1); // 20 h since last correct
    expect(prog([ans("a", 0, false), ans("a", MIN, true)]).streak).toBe(0); // immediate retry
    const guess = [ans("a", 0, true), ans("a", D, true, { confidence: "guess" })];
    expect(prog(guess).streak).toBe(1);
    expect(dueIn(guess)).toBe(D);
  });
  it("keeps misconceptions until the same question is answered right", () => {
    const miss = ans("a", 0, false);
    expect(prog([miss]).misconceptions).toEqual(["bad a 1"]);
    expect(prog([miss, ans("a", 1, true, { questionId: "a-q2" })]).misconceptions).toEqual(["bad a 1"]);
    expect(prog([miss, ans("a", 1, true)]).misconceptions).toEqual([]);
  });
  it("lists new or shaky direct prerequisites, ordering events by time", () => {
    expect(prog([], "c").weakPrerequisites).toEqual(["b"]);
    expect(prog([view("b", 0)], "c").weakPrerequisites).toEqual([]);
    expect(prog([ans("b", H, false), ans("b", 0, true)], "c").weakPrerequisites).toEqual(["b"]);
  });
});

describe("planSession", () => {
  it("introduces concepts in order with a practice question and honest totals", () => {
    const items = plan(chain(), []);
    expect(show(items)).toEqual(["new:a-core", "practice:a-q1", "new:b-core", "practice:b-q1", "new:c-core", "practice:c-q1", "stop"]);
    expect(items.at(-1)).toEqual({ kind: "stop", minutes: 5, reels: 3, questions: 3 });
  });
  it("puts 4 reviews first, then one per two new concepts", () => {
    const b = bundle([..."abcdef"].map((c): Spec => [c]).concat([["n1"], ["n2"], ["n3"]]), { reelMs: 1000 });
    const events = [..."abcdef"].map((c, i) => ans(c, i * MIN, true));
    expect(show(plan(b, events, { kind: "continue" }, 5 * D))).toEqual([
      "review:a-q2", "review:b-q2", "review:c-q2", "review:d-q2",
      "new:n1-core", "practice:n1-q1", "new:n2-core", "practice:n2-q1", "review:e-q2",
      "new:n3-core", "practice:n3-q1", "review:f-q2", "stop",
    ]);
  });
  it("asks a watched concept without replaying its reel", () => {
    expect(show(plan(bundle([["a"]]), [view("a", 0)]))).toEqual(["practice:a-q1", "stop"]);
  });
  it("defaults to about 12 minutes", () => {
    const items = plan(bundle(Array.from({ length: 20 }, (_, i): Spec => [`k${i}`])), []);
    expect(items.at(-1)).toMatchObject({ reels: 7, minutes: 12 });
  });
  it("quick fits the budget and is never empty", () => {
    const b = bundle(Array.from({ length: 20 }, (_, i): Spec => [`k${i}`]));
    expect(plan(b, [], { kind: "quick", minutes: 5 }).at(-1)).toMatchObject({ reels: 3, questions: 3 });
    const long = bundle([["a"]], { reelMs: 20 * MIN });
    expect(show(plan(long, [], { kind: "quick", minutes: 5 }))).toEqual(["new:a-core", "stop"]);
  });
  it("weak: shaky by most recent miss, then overdue", () => {
    const b = bundle([["a"], ["b"], ["c"]]);
    const events = [ans("a", 0, false), ans("b", H, false), ans("c", 0, true)];
    expect(show(plan(b, events, { kind: "weak" }, 2 * D))).toEqual([
      "repair:b-remedial", "review:b-q2", "repair:a-remedial", "review:a-q2", "repair:c-remedial", "review:c-q2", "stop",
    ]);
  });
  it("unit: stays in the unit, adding only missing outside prerequisites", () => {
    const b = bundle([["a"], ["b", ["a"]], ["c", ["b"], "u2"], ["d", ["c"], "u2"], ["e", [], "u3"]]);
    const mode: SessionMode = { kind: "unit", unitId: "u2" };
    expect(show(plan(b, [], mode))).toEqual([
      "prerequisite:a-core", "prerequisite:b-core", "new:c-core", "practice:c-q1", "new:d-core", "practice:d-q1", "stop",
    ]);
    expect(show(plan(b, [view("b", 0)], mode))[0]).toBe("new:c-core");
  });
  it("reviews with the least recently asked question", () => {
    const b = bundle([["a"]], { nq: 3 });
    const events = [ans("a", 0, true, { questionId: "a-q2" }), ans("a", MIN, true, { questionId: "a-q1" })];
    expect(show(plan(b, events, { kind: "continue" }, 5 * D))).toEqual(["review:a-q3", "stop"]);
  });
  it("starts with a second explanation the student left unfinished, once", () => {
    const b = bundle([["a"], ["b"]]);
    const missed = [view("a", 0), ans("a", MIN, false), ev(2 * MIN, { kind: "reel-open", conceptId: "a", reelId: "a-remedial" })];
    expect(show(plan(b, missed, { kind: "continue" }, H))).toEqual(["repair:a-remedial", "recheck:a-q2", "new:b-core", "practice:b-q1", "stop"]);
    const finished = [...missed, ev(3 * MIN, { kind: "reel-finish", conceptId: "a", reelId: "a-remedial" })];
    expect(show(plan(b, finished, { kind: "continue" }, H))).toEqual(["review:a-q2", "new:b-core", "practice:b-q1", "stop"]);
    const recovered = [...missed, ans("a", 3 * MIN, true, { questionId: "a-q2" })];
    expect(show(plan(b, recovered, { kind: "continue" }, H))).toEqual(["new:b-core", "practice:b-q1", "stop"]);
  });
  it("returns only the stop item when there is nothing to do", () => {
    expect(plan(bundle([["a"]]), [ans("a", 0, true)])).toEqual([{ kind: "stop", minutes: 0, reels: 0, questions: 0 }]);
  });
});

describe("react", () => {
  const b = bundle([["p"], ["a", ["p"]], ["z"]]);
  const rest: FeedItem[] = [
    { kind: "reel", reelId: "z-core", why: "new" },
    { kind: "question", questionId: "z-q1", why: "practice" },
    { kind: "question", questionId: "z-q2", why: "practice" },
    { kind: "stop", minutes: 4, reels: 2, questions: 4 },
  ];
  const run = (events: StudyEvent[], last: StudyEvent, queue = rest) => learning.react(b, events, queue, last, when(H));

  it("inserts repair now and a different question two items later", () => {
    const last = ans("a", 0, false);
    const out = run([last], last);
    expect(show(out)).toEqual(["repair:a-remedial", "new:z-core", "practice:z-q1", "recheck:a-q2", "practice:z-q2", "stop"]);
    expect(out.at(-1)).toEqual({ kind: "stop", minutes: 6, reels: 3, questions: 5 });
  });
  it("puts a shaky prerequisite first", () => {
    const last = ans("a", MIN, false);
    expect(show(run([ans("p", 0, false)], last)).slice(0, 2)).toEqual(["prerequisite:p-core", "repair:a-remedial"]);
  });
  it("repairs a concept only once per session", () => {
    const first = ans("a", 0, false);
    const second = ans("a", MIN, false, { questionId: "a-q2" });
    expect(run([first, second], second)).toBe(rest);
    const later = ans("a", D, false);
    expect(run([first, later], later)[0]).toMatchObject({ why: "repair" });
  });
  it("leaves the queue alone on a correct answer", () => {
    const last = ans("a", 0, true);
    expect(run([last], last)).toBe(rest);
  });
  it("keeps a pending recheck unless the answer was the recheck", () => {
    const miss = ans("a", 0, false);
    const hit = ans("a", MIN, true);
    const pending = run([miss], miss).slice(1);
    expect(run([miss, hit], hit, pending)).toBe(pending);
    const leftover: FeedItem[] = [{ kind: "reel", reelId: "a-remedial", why: "repair" }, ...rest];
    expect(show(run([miss, hit], hit, leftover))).toEqual(show(rest));
  });
});

describe("mergeEvents", () => {
  it("unions by id, sorts by time then id, mutates nothing", () => {
    const late = ans("a", H, true), early = ans("a", 0, true), tie = ans("b", 0, true);
    const x = [late, tie], y = [early, late];
    expect(learning.mergeEvents(x, y)).toEqual([early, tie, late]);
    expect([x, y]).toEqual([[late, tie], [early, late]]);
  });
});

describe("properties", () => {
  let seed = 7;
  const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

  function world() {
    const specs: Spec[] = [];
    for (let i = 0, n = 1 + rand(10); i < n; i++) {
      specs.push([`k${i}`, specs.filter(() => rand(4) === 0).slice(0, 3).map((s) => s[0]), `u${rand(3)}`]);
    }
    const b = bundle(specs, { nq: 1 + rand(3), reelMs: 1000 + rand(8 * MIN) });
    const events = Array.from({ length: rand(25) }, () => {
      const c = specs[rand(specs.length)]![0];
      return rand(4) === 0 ? view(c, rand(10 * D)) : ans(c, rand(10 * D), rand(3) > 0, rand(6) === 0 ? { confidence: "guess" } : {});
    });
    return { b, events };
  }
  const modes: SessionMode[] = [
    { kind: "continue" }, { kind: "quick", minutes: 5 }, { kind: "quick", minutes: 15 },
    { kind: "weak" }, { kind: "unit", unitId: "u1" },
  ];
  const itemMs = (b: CourseBundle, i: FeedItem) =>
    i.kind === "reel" ? b.reels.find((r) => r.id === i.reelId)!.timeline.totalMs : i.kind === "question" ? 35_000 : 0;

  it("respects prerequisites, ends with one stop, stays within budget", () => {
    for (let run = 0; run < 400; run++) {
      const { b, events } = world();
      const state = learning.progress(b, events, when(5 * D));
      for (const mode of modes) {
        const items = plan(b, events, mode, 5 * D);
        expect(items.findIndex((i) => i.kind === "stop")).toBe(items.length - 1);

        const seen = new Set([...state.values()].filter((p) => p.state !== "new").map((p) => p.conceptId));
        const asked: string[] = [];
        for (const i of items) {
          if (i.kind === "stop") continue;
          const id = i.kind === "reel" ? b.reels.find((r) => r.id === i.reelId)!.conceptId : b.questions.find((q) => q.id === i.questionId)!.conceptId;
          if (!seen.has(id)) for (const p of b.concepts.find((c) => c.id === id)!.prerequisites) expect(seen).toContain(p);
          seen.add(id);
          if (i.kind === "question") asked.push(i.questionId);
        }
        expect(new Set(asked).size).toBe(asked.length);

        if (mode.kind === "quick" && items.length > 2) {
          expect(items.reduce((s, i) => s + itemMs(b, i), 0)).toBeLessThanOrEqual(mode.minutes * MIN);
        }
      }
    }
  });

  it("react terminates over 200 consecutive wrong answers", () => {
    for (let run = 0; run < 20; run++) {
      const { b } = world();
      let queue = plan(b, []);
      const events: StudyEvent[] = [];
      let answers = 0;
      for (let t = 0; queue[0]!.kind !== "stop" && answers < 200; t += 35_000) {
        const item = queue[0]!;
        queue = queue.slice(1);
        if (item.kind !== "question") continue;
        const conceptId = b.questions.find((q) => q.id === item.questionId)!.conceptId;
        const last = ans(conceptId, t, false, { questionId: item.questionId });
        events.push(last);
        answers++;
        queue = learning.react(b, events, queue, last, when(t));
      }
      expect(queue.map((i) => i.kind)).toEqual(["stop"]);
    }
  });

  it("mergeEvents is commutative and idempotent", () => {
    for (let run = 0; run < 100; run++) {
      const pool = world().events;
      const a = pool.filter(() => rand(2)), c = pool.filter(() => rand(2));
      const ab = learning.mergeEvents(a, c);
      expect(learning.mergeEvents(c, a)).toEqual(ab);
      expect(learning.mergeEvents(ab, ab)).toEqual(ab);
      expect(learning.mergeEvents(ab, a)).toEqual(ab);
    }
  });
});
