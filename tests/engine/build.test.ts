import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CourseBundle, THEMES } from "../../src/schema/index.ts";
import { answerFor, demoAt, drive, fakeVoice, tempDir, testEngine } from "./helpers.ts";

describe("build", () => {
  it("orders reels, spreads themes and compiles equations", async () => {
    const { engine, courseId } = await demoAt();
    const { dir, minutes } = await engine.build(courseId);
    const bundle = CourseBundle.parse(JSON.parse(readFileSync(join(dir, "course.json"), "utf8")));
    const order = bundle.concepts.map((c) => c.id);
    for (const c of bundle.concepts) for (const p of c.prerequisites) expect(order.indexOf(p)).toBeLessThan(order.indexOf(c.id));
    expect(bundle.reels.map((r) => [r.role, r.conceptId])).toEqual([...order.map((id) => ["core", id]), ...order.map((id) => ["remedial", id])]);

    const themes = bundle.reels.map((r) => r.theme);
    themes.forEach((t, i) => expect(t).not.toBe(themes[i - 1]));
    order.forEach((_, i) => expect(themes[i + order.length]).not.toBe(themes[i]));
    for (const t of THEMES) expect(themes.filter((x) => x === t).length).toBeGreaterThanOrEqual(2);

    for (const r of bundle.reels) {
      expect(r.questionIds).toEqual(bundle.questions.filter((q) => q.conceptId === r.conceptId).map((q) => q.id));
      r.scenes.forEach((s, i) => {
        if (s.kind === "equation") expect(r.mathml[String(i)]).toEqual(s.beats.map(() => expect.stringContaining("<math")));
      });
    }
    expect(bundle.reels.some((r) => Object.keys(r.mathml).length)).toBe(true);
    const cited = new Set([...JSON.stringify([bundle.objectives, bundle.dates, bundle.concepts, bundle.reels, bundle.questions]).matchAll(/"chunkId":"([^"]+)"/g)].map((m) => m[1]));
    expect(new Set(bundle.sources.map((s) => s.chunkId))).toEqual(cited);
    expect(minutes).toBeGreaterThan(0);
  });

  it("includes only verified concepts and drops links to the others", async () => {
    const { engine, courseId } = await demoAt("concepts");
    await expect(engine.build(courseId)).rejects.toMatchObject({ code: "nothing_verified", hint: expect.stringContaining("verify") });
    expect(() => engine.buildDir(courseId)).toThrow(expect.objectContaining({ code: "not_built" }));
    await expect(engine.exportHtml(courseId)).rejects.toMatchObject({ code: "not_built" });
    drive(engine, courseId, (p) => p.taskId === "lesson:hash-collisions");
    engine.submit(courseId, "concepts:u-search", answerFor(engine, courseId, "concepts:u-search"));
    drive(engine, courseId, (p) => p.taskId === "verify:linear-vs-binary"); // and that check never comes back
    drive(engine, courseId, (p) => p.taskId === "lesson:hash-collisions");
    await engine.build(courseId);
    const { concepts, reels, coverage } = engine.bundle(courseId);
    expect(concepts.map((c) => [c.id, c.prerequisites])).toEqual([["sorted-invariant", []]]);
    expect(reels).toHaveLength(2);
    expect(coverage.taught).toBeLessThan(coverage.supported);
  });

  it("speaks each narration once", async () => {
    const voice = fakeVoice();
    const { engine, courseId } = await demoAt(undefined, { voice });
    await engine.build(courseId);
    expect((await engine.build(courseId)).version).toBe(2);
    expect(voice.spoken).toHaveLength(12);
    const silent = await engine.build(courseId, { voice: false });
    expect(silent.warnings).toEqual([]);
    expect(engine.bundle(courseId).reels.every((r) => !r.audio && r.timeline.totalMs > 0)).toBe(true);
  });

  it("times captions with the real voice module when no voice is wanted", async () => {
    const { engine, courseId } = await demoAt(undefined, { voice: undefined });
    await engine.build(courseId, { voice: false });
    for (const r of engine.bundle(courseId).reels) expect(r.timeline.beatStarts.map((s) => s.length)).toEqual(r.scenes.map((s) => s.beats.length));
  });

  it("falls back to captions when the voice fails", async () => {
    const broken = { ...fakeVoice(), narrateReel: async () => Promise.reject(new Error("no model")) };
    const { engine, courseId } = await demoAt(undefined, { voice: broken });
    const { warnings, dir } = await engine.build(courseId);
    expect(warnings).toEqual([expect.stringContaining("no model"), expect.stringContaining("no model"), expect.stringContaining("remaining reels")]);
    expect(engine.bundle(courseId).reels.some((r) => r.audio)).toBe(false);
    expect(readdirSync(join(dir, "audio"))).toEqual([]);
  });

  it("keeps the last good build when a later one fails", async () => {
    const first = await demoAt();
    const good = await first.engine.build(first.courseId);
    first.engine.close();
    // An impossible timeline makes the final bundle check fail.
    const lying = { ...fakeVoice(), estimateTimeline: () => ({ beatStarts: [], totalMs: -1 }) };
    const { engine } = testEngine({ home: first.home, voice: lying });
    await expect(engine.build(first.courseId, { voice: false })).rejects.toMatchObject({ code: "invalid_bundle" });
    expect(engine.buildDir(first.courseId)).toBe(good.dir);
    expect(engine.bundle(first.courseId).version).toBe(1);
    expect(engine.status(first.courseId).version).toBe(1);
    expect(readdirSync(join(good.dir, ".."))).toEqual(["1"]);
  });

  it("says so when the player is not built", async () => {
    const { engine, courseId } = await demoAt(undefined, { player: join(tempDir(), "index.html") });
    await expect(engine.build(courseId)).rejects.toMatchObject({ code: "player_missing", hint: expect.stringContaining("npm run build") });
  });
});

describe("export", () => {
  it("puts everything into one file, ahead of the app script", async () => {
    const { engine, courseId } = await demoAt();
    await engine.build(courseId);
    const file = await engine.exportHtml(courseId, join(tempDir(), "sub", "demo.html"));
    const html = readFileSync(file, "utf8");
    const data = (id: string) => /^([\s\S]*?)<\/script>/.exec(html.slice(html.indexOf(`<script type="application/json" id="${id}">`) + `<script type="application/json" id="${id}">`.length))![1]!;
    expect(html.indexOf('id="skroll-audio"')).toBeLessThan(html.indexOf('<script type="module">'));
    expect(data("skroll-course")).not.toContain("<");
    expect(JSON.parse(data("skroll-course"))).toEqual(engine.bundle(courseId));
    const audio = JSON.parse(data("skroll-audio"));
    const reel = engine.bundle(courseId).reels[0]!;
    expect(Buffer.from(audio[reel.audio!].replace("data:audio/mpeg;base64,", ""), "base64").toString()).toBe(`mp3 of ${reel.id}`);
    expect(html.endsWith("</body></html>")).toBe(true);
    expect(existsSync(await engine.exportHtml(courseId))).toBe(true);
  });
});
