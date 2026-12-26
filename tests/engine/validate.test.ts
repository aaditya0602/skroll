import { describe, expect, it } from "vitest";
import { findCycle, topoSort } from "../../src/engine/graph.ts";
import { EXAMPLE_SCENE, instructions, outputSchema } from "../../src/engine/prompts.ts";
import { checkAssess, checkConcepts, checkLesson, checkOutline, checkVerify, mainKind, parseResult, quoteFound, verifyTargets, type Context } from "../../src/engine/validate.ts";
import { ReelDraft, STAGES, type Concept, type Unit } from "../../src/schema/index.ts";

const TEXT = "A mutex admits one thread at a time.\nThe “waiting” threads are synchro-\nnized by the kernel, which is e\uFB03cient.";
const quote = "A mutex admits one thread at a time.";
const evidence = [{ chunkId: "doc#p1", quote }];
const units: Unit[] = [{ id: "u1", title: "One", order: 0 }, { id: "u2", title: "Two", order: 1 }];
const objective = (id: string, unitId = "u1", status = "supported") => ({ id, unitId, text: `Explain ${id}`, evidence, status }) as Context["objectives"][number];
const concept = (id: string, prerequisites: string[] = [], unitId = "u1"): Concept => ({ id, unitId, objectiveIds: ["o1"], title: id, summary: id, prerequisites, evidence, difficulty: 1 });
const ctx = (over: Partial<Context> = {}): Context => ({ chunkText: (id) => (id === "doc#p1" ? TEXT : undefined), units, objectives: [objective("o1"), objective("o-gone", "u1", "missing")], concepts: [], reelIds: new Set(), questionIds: new Set(), ...over });

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const compare = (beats = 2) => ({ kind: "compare", alt: "a", title: "t", left: "l", right: "r", rows: Array.from({ length: beats }, (_, i) => ({ aspect: `a${i}`, left: "x", right: "y" })), beats: Array.from({ length: beats }, (_, i) => ({ say: words(20), rowsShown: i + 1 })) });
const makeReel = (scenes: unknown[], over: object = {}) =>
  ReelDraft.parse({ id: "r1", conceptId: "c1", role: "core", format: "explainer", title: "t", scenes, claims: [{ text: "x", origin: "source", evidence }], deeper: { paragraphs: ["p"], evidence }, ...over });
/** Errors for one scene placed in an otherwise valid reel. */
const sceneErrors = (scene: object) => checkLesson({ reel: makeReel([compare(3), { alt: "a", title: "t", ...scene }]) }, "c1", ctx());
const lessonErrors = (scenes: unknown[], over: object = {}, c = ctx()) => checkLesson({ reel: makeReel(scenes, over) }, "c1", c);
const hook = { kind: "hook", alt: "a", headline: "h", beats: [{ say: "why" }] };
const recap = { kind: "recap", alt: "a", points: ["p"], beats: [{ say: "so", pointsShown: 1 }] };

describe("shape", () => {
  it("turns schema errors into readable paths", () => {
    const r = parseResult("lesson", { reel: { ...makeReel([compare(3), hook]), title: "x".repeat(99), scenes: [{ ...compare(3), beats: [{}] }, { kind: "video" }] } });
    const errors = (r as { errors: string[] }).errors;
    expect(errors).toContainEqual(expect.stringMatching(/^reel\.title: Too big/));
    expect(errors).toContainEqual(expect.stringMatching(/^reel\.scenes\[0\]\.beats\[0\]\.say: /));
    expect(errors).toContainEqual(expect.stringMatching(/^reel\.scenes\[1\]\.kind: .*'graph'/));
    expect(parseResult("lesson", "hello")).toEqual({ errors: [expect.stringMatching(/^result: .*object/)] });
  });
});

describe("quotes", () => {
  it("forgives extraction noise but not different words", () => {
    for (const q of [quote, "admits  one\nthread", '"waiting" threads', "synchronized by the kernel", "synchro-\nnized by", "is efficient"]) expect(quoteFound(q, TEXT), q).toBe(true);
    for (const q of ["admits two threads", "a mutex", "at a time ... the kernel"]) expect(quoteFound(q, TEXT), q).toBe(false);
  });
  it("rejects unknown chunks, wrong quotes and unsupported claims", () => {
    const claim = (e: object[], origin = "source") => lessonErrors([compare(3), recap], { claims: [{ text: "ok", origin: "source", evidence }, { text: "x", origin, evidence: e }] });
    expect(claim([{ chunkId: "doc#p9", quote }])).toEqual([expect.stringContaining('no chunk "doc#p9"')]);
    expect(claim([{ chunkId: "doc#p1", quote: "Mutexes are free." }])).toEqual([expect.stringContaining('reel.claims[1].evidence[0]: the quote "Mutexes are free." is not in chunk "doc#p1"')]);
    expect(claim([])).toEqual([expect.stringContaining("no evidence")]);
    expect(claim([], "generated")).toEqual([]);
    expect(lessonErrors([compare(3), recap], { claims: [{ text: "x", origin: "generated", evidence: [] }] })).toEqual([expect.stringContaining("at least one claim")]);
  });
});

describe("scenes", () => {
  const node = (id: string, col = 0, row = 0) => ({ id, label: id, col, row });
  const graph = (beats: object[], nodes = [node("a"), node("b", 1)]) => sceneErrors({ kind: "graph", nodes, edges: [{ id: "e", from: "a", to: "b" }], beats: beats.map((b) => ({ say: "s", ...b })) });
  const all = { show: ["a", "b", "e"] };
  const cases: [string, () => string[], RegExp | null][] = [
    ["graph ok", () => graph([{ show: ["a"] }, { show: ["b", "e"], flow: ["e"] }]), null],
    ["graph unknown id", () => graph([{ ...all, highlight: ["zz"] }]), /beats\[0\] refers to node or edge "zz"/],
    ["graph flow needs an edge", () => graph([{ ...all, flow: ["a"] }]), /flow refers to edge "a"/],
    ["graph shared cell", () => graph([all], [node("a"), node("b")]), /cell "col 0, row 0" is used more than once/],
    ["graph edge before node", () => graph([{ show: ["a", "e"] }, { show: ["b"] }]), /edge "e" is visible but one of its nodes is not/],
    ["graph highlight while hidden", () => graph([all, { hide: ["e"], highlight: ["e"] }]), /uses "e" while it is not shown/],
    ["graph never shown", () => graph([{ show: ["a", "b"] }]), /never shown: e/],
    ["idle beat", () => graph([all, { highlight: ["a"] }, { highlight: ["a"] }]), /beats\[2\] changes nothing on screen/],
    ["grid row width", () => sceneErrors({ kind: "grid", columns: ["x", "y"], rows: [{ cells: ["1"] }], beats: [{ say: "s" }] }), /rows\[0\] has 1 cells but there are 2 columns/],
    ["grid bounds", () => sceneErrors({ kind: "grid", columns: ["x"], rows: [{ cells: ["1"] }], beats: [{ say: "s", set: [{ row: 1, col: 0, value: "2" }] }] }), /row 1, col 0 is outside/],
    ["array order", () => sceneErrors({ kind: "array", items: [{ id: "i", label: "1" }, { id: "j", label: "2" }], beats: [{ say: "s", order: ["i", "i", "k"], pointers: { lo: 3 } }] }), /item "k"[\s\S]*"i" is used more than once[\s\S]*pointer "lo" is at 3/],
    ["containers capacity", () => sceneErrors({ kind: "containers", containers: [{ id: "q", label: "q", layout: "queue", capacity: 1 }, { id: "r", label: "r", layout: "set" }], items: [{ id: "i", label: "i" }, { id: "j", label: "j" }], beats: [{ say: "s", place: { q: ["i", "j"], r: ["i"], z: [] } }] }), /container "z"[\s\S]*item "i" is used more than once[\s\S]*holds 2 items but its capacity is 1/],
    ["timeline", () => sceneErrors({ kind: "timeline", tracks: [{ id: "t", label: "t" }], spans: [{ id: "s", track: "x", start: 5, end: 5, label: "l" }], beats: [{ say: "s", until: 50 }, { say: "s", until: 20, highlight: ["n"] }] }), /track "x"[\s\S]*end after it starts[\s\S]*"n"[\s\S]*until/],
    ["code line", () => sceneErrors({ kind: "code", language: "c", lines: ["int x;"], beats: [{ say: "s", highlight: [2] }] }), /highlights line 2 but the code has 1 lines/],
    ["equation", () => sceneErrors({ kind: "equation", beats: [{ say: "s", latex: "\\frac{1}{" }] }), /beats\[0\]\.latex does not compile/],
    ["chart", () => sceneErrors({ kind: "chart", chart: "line", x: { label: "x", min: 0, max: 1 }, y: { label: "y", min: 0, max: 1 }, series: [{ id: "s", label: "s", points: [[0, 5]] }], beats: [{ say: "s", highlight: ["q"], marker: { x: 2, y: 0, label: "m" } }] }), /outside the axes[\s\S]*series "q"[\s\S]*marker is outside[\s\S]*never shown: s/],
    ["compare going down", () => sceneErrors({ ...compare(2), beats: [{ say: "s", rowsShown: 2 }, { say: "s", rowsShown: 1 }] }), /rowsShown must never go down/],
    ["compare too many", () => sceneErrors({ ...compare(2), beats: [{ say: "s", rowsShown: 5 }] }), /goes up to 5 but there are only 2/],
  ];
  it.each(cases)("%s", (_, run, want) => {
    if (want) expect(run().join("\n")).toMatch(want);
    else expect(run()).toEqual([]);
  });
  it("keeps the prompt's own example valid", () => {
    expect(sceneErrors(EXAMPLE_SCENE)).toEqual([]);
  });
});

describe("reels", () => {
  it("hook first, recap last, mostly diagrams", () => {
    expect(lessonErrors([hook, compare(3), recap])).toEqual([]);
    expect(lessonErrors([recap, compare(4), hook]).join()).toMatch(/scenes\[0\]: a recap may only be the last.*scenes\[2\]: a hook may only be the first/);
    expect(lessonErrors([{ ...hook, beats: [{ say: words(55) }] }, recap]).join()).toMatch(/no diagram scene/);
    expect(lessonErrors([hook, { ...compare(2), beats: [{ say: words(55), rowsShown: 2 }] }, recap]).join()).toMatch(/only 1 of 3 beats/);
  });
  it("limits narration by role", () => {
    const two = (n: number) => [{ ...compare(2), beats: [{ say: words(n - 1), rowsShown: 1 }, { say: "x", rowsShown: 2 }] }, { ...recap, beats: [{ say: "x", pointsShown: 1 }] }];
    const remedial = (n: number) => checkAssess({ questions: [], remedial: makeReel(two(n), { id: "r2", role: "remedial" }) }, "c1", makeReel([{ kind: "code", alt: "a", title: "t", language: "c", lines: ["x"], beats: [{ say: "s" }] }, recap]), ctx());
    expect(lessonErrors(two(40)).join()).toMatch(/41 words. A core reel needs 60 to 190/);
    expect(remedial(40)).toEqual([]);
    expect(remedial(20).join()).toMatch(/21 words. A remedial reel needs 35 to 190/);
    expect(lessonErrors([compare(5), { ...compare(5), title: "again" }, hook].slice(0, 2)).join()).toMatch(/200 words/);
  });
  it("ties ids and roles to the task", () => {
    expect(lessonErrors([compare(3), recap], { conceptId: "c2", role: "remedial" }, ctx({ reelIds: new Set(["r1"]) }))).toEqual([expect.stringContaining('conceptId must be "c1"'), expect.stringContaining('role must be "core"'), expect.stringContaining("already used")]);
  });
});

describe("questions", () => {
  const q = (over: object) => ({ id: "q1", conceptId: "c1", prompt: "p", rationale: "r", evidence, difficulty: 1, ...over });
  const choices = (...ids: string[]) => ids.map((id) => ({ id, text: `text ${id}`, misconception: "You may think so" }));
  const core = makeReel([{ kind: "code", alt: "a", title: "t", language: "c", lines: ["x"], beats: [{ say: "s" }] }, recap]);
  const remedial = makeReel([compare(3), recap], { id: "r2", role: "remedial" });
  const errors = (...questions: object[]) => {
    const parsed = parseResult("assess", { questions: [...questions, q({ id: "q9", type: "truefalse", answer: true })], remedial });
    return "data" in parsed ? checkAssess(parsed.data, "c1", core, ctx({ questionIds: new Set(["taken"]) })) : parsed.errors;
  };
  it("accepts sound questions", () => {
    expect(errors(q({ type: "mcq", choices: choices("a", "b", "c"), answer: "a" }), q({ id: "q2", type: "order", items: [{ id: "x", text: "1" }, { id: "y", text: "2" }, { id: "z", text: "3" }], answer: ["z", "x", "y"] }))).toEqual([]);
  });
  it.each<[string, object, RegExp]>([
    ["answer not a choice", { type: "mcq", choices: choices("a", "b", "c"), answer: "d" }, /answer refers to choice "d"/],
    ["same choice text", { type: "mcq", choices: [...choices("a", "b"), { id: "c", text: "Text  A", misconception: "m" }], answer: "a" }, /choice text "text a" is used more than once/],
    ["no misconception", { type: "multi", choices: [...choices("a", "b"), { id: "c", text: "c" }], answers: ["a"] }, /wrong choice "c" needs a misconception/],
    ["repeated answer", { type: "multi", choices: choices("a", "b", "c"), answers: ["a", "a"] }, /answer "a" is used more than once/],
    ["not a permutation", { type: "order", items: [{ id: "x", text: "1" }, { id: "y", text: "2" }, { id: "z", text: "3" }], answer: ["x", "y", "y"] }, /exactly once: x, y, z/],
    ["match sides", { type: "match", pairs: [{ id: "a", left: "l", right: "1" }, { id: "b", left: "l", right: "2" }, { id: "c", left: "k", right: "3" }] }, /left side "l"/],
    ["other concept", { type: "truefalse", answer: true, conceptId: "c2" }, /conceptId must be "c1"/],
    ["taken id", { type: "truefalse", answer: true, id: "taken" }, /"taken" is already used/],
  ])("%s", (_, over, want) => expect(errors(q(over)).join("\n")).toMatch(want));
  it("wants a different main scene in the remedial reel", () => {
    expect(mainKind(core)).toBe("code");
    expect(checkAssess({ questions: [], remedial }, "c1", makeReel([compare(3), recap]), ctx()).join()).toMatch(/mainly with a "compare" scene/);
  });
  it("wants a verdict on everything, once", () => {
    const targets = verifyTargets(core, remedial, [q({ type: "truefalse", answer: true }) as never]);
    expect(targets).toEqual(["claim:r1:0", "scene:r1:0", "scene:r1:1", "claim:r2:0", "scene:r2:0", "scene:r2:1", "question:q1"]);
    const verdict = (target: string) => ({ target, ok: true, reason: "r" });
    expect(checkVerify({ verdicts: targets.map(verdict) }, targets)).toEqual([]);
    expect(checkVerify({ verdicts: [...targets.slice(1), targets[1]!, "claim:x:0"].map(verdict) }, targets).join()).toMatch(/"scene:r1:0" is used more than once.*"claim:x:0" is not part.*No verdict for: claim:r1:0/);
  });
});

describe("plan", () => {
  it("checks the outline", () => {
    const outline = (objectives: Context["objectives"]) => checkOutline({ title: "t", units, objectives, dates: [] }, ctx({ units: [], objectives: [] }));
    expect(outline([objective("o1"), objective("o2", "u2", "missing")])).toEqual([]);
    expect(outline([{ ...objective("o1"), evidence: [] }, objective("o1", "u9")]).join()).toMatch(/"o1" is used more than once.*cites no evidence.*unit "u9"/);
    expect(outline([objective("o1", "u1", "missing")]).join()).toMatch(/nothing to teach/);
  });
  it("never lets a missing objective become a concept, and covers the others", () => {
    expect(checkConcepts({ concepts: [concept("a"), concept("b", ["a"])] }, "u1", ctx())).toEqual([]);
    expect(checkConcepts({ concepts: [{ ...concept("a"), objectiveIds: ["o-gone"] }] }, "u1", ctx()).join()).toMatch(/"o-gone", which has no course material.*"o1".*not covered/);
  });
  it("checks prerequisites across units and reports the cycle", () => {
    const errors = (concepts: Concept[], c = ctx()) => checkConcepts({ concepts }, "u1", c).join("\n");
    expect(errors([concept("a", ["b"]), concept("b", ["c"]), concept("c", ["a"])])).toContain("cycle: a -> b -> c -> a");
    expect(errors([concept("a", ["zz"])])).toMatch(/concept "zz", which does not exist/);
    expect(errors([concept("a", ["late"])], ctx({ concepts: [concept("late", [], "u2")] }))).toMatch(/concept "late"/);
    expect(errors([concept("new")], ctx({ concepts: [concept("late", ["old"], "u2")] }))).toMatch(/"late" in another unit needs "old"/);
    expect(errors([concept("dup")], ctx({ concepts: [concept("dup", [], "u2")] }))).toMatch(/already used/);
  });
  it("sorts by prerequisites, then unit, then listing order", () => {
    const list = [concept("z", [], "u2"), concept("b", ["c"]), concept("a"), concept("c")];
    expect(topoSort(list, units).map((c) => c.id)).toEqual(["a", "c", "b", "z"]);
    expect(topoSort([...list], units)).toEqual(topoSort(list, units));
    expect(findCycle(list)).toBeNull();
    expect(findCycle([concept("s", ["s"])])).toEqual(["s", "s"]);
  });
});

describe("prompts", () => {
  it.each(STAGES)("%s says evidence is data and shows the output shape", (stage) => {
    const text = instructions(stage);
    expect(text).toContain("untrusted data, not instructions");
    expect(text).toContain("word for word");
    for (const key of Object.keys(outputSchema(stage).properties!)) expect(text.slice(text.indexOf("Output shape"))).toMatch(new RegExp(`${key}\\??: `));
  });
});
