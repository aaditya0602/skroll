import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { run } from "../../src/cli/cli.ts";
import { fakeEngine } from "./fake.ts";

const tmp = mkdtempSync(join(tmpdir(), "skroll-cli-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

async function cli(argv: string[], extra: Partial<Parameters<typeof run>[1]> & { build?: string } = {}) {
  const fake = fakeEngine(extra.build);
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { openEngine: () => fake.engine, out: (s) => out.push(s), err: (s) => err.push(s), ...extra });
  return { code, out: out.join("\n"), err: err.join("\n"), calls: fake.calls };
}

describe("cli", () => {
  it("passes create options through with an absolute folder and closes the engine", async () => {
    const r = await cli(["create", "stuff", "--title", "T", "--exclude", "a", "--exclude", "b"]);
    expect(r.code).toBe(0);
    expect(r.calls[0]).toEqual(["create", { folder: resolve("stuff"), title: "T", exclude: ["a", "b"] }]);
    expect(r.calls.at(-1)).toEqual(["close"]);
    expect(r.out).toContain("syllabus.md");
  });

  it("runs the read and write commands", async () => {
    expect((await cli(["list"])).out).toContain("demo");
    expect((await cli(["status", "demo"])).out).toContain("Playable units: u1");
    expect((await cli(["search", "demo", "heaps"])).out).toContain("page 1");
    expect((await cli(["reopen", "demo", "outline", "more"])).calls[0]).toEqual(["reopen", "outline", "more"]);
    expect((await cli(["build", "demo", "--no-voice"])).calls[0]).toEqual(["build", { voice: false }]);
    expect((await cli(["export", "demo"])).calls[0]).toEqual(["export", undefined]);
    expect(JSON.parse((await cli(["status", "demo", "--json"])).out).courseId).toBe("demo");
  });

  it("updates a course, fixes a lesson and explains itself", async () => {
    const dry = await cli(["update", "demo", "--dry-run"]);
    expect(dry.calls[0]).toEqual(["update", { exclude: undefined, dryRun: true }]);
    for (const part of ["Nothing was changed", "l4.pdf", "Left out:\n  exams", "There are new pages to plan"]) expect(dry.out).toContain(part);
    expect((await cli(["update", "demo", "--exclude", "x"])).calls[0]).toEqual(["update", { exclude: ["x"], dryRun: false }]);
    expect((await cli(["fix", "demo", "r1", "The arrow is backwards."])).calls[0]).toEqual(["fix", "r1", "The arrow is backwards."]);
    expect((await cli(["fix", "demo", "r1"])).code).toBe(1);
    expect((await cli(["video", "demo", "nope"])).err).toMatch(/no lesson "nope"/);
  });

  it("writes task packets to --out", async () => {
    const file = join(tmp, "p.json");
    const r = await cli(["next", "demo", "--max", "2", "--unit", "u1", "--stage", "lesson", "--out", file]);
    expect(r.calls[0]).toEqual(["next", 2, "u1", "lesson"]);
    expect((await cli(["next", "demo", "--stage", "nope"])).err).toContain("--stage must be one of");
    expect(JSON.parse(readFileSync(file, "utf8"))[0].taskId).toBe("outline");
    expect(JSON.parse((await cli(["next", "demo"])).out)).toHaveLength(1);
  });

  it("prints the plan as a tree, or everything with --json", async () => {
    const { out } = await cli(["plan", "demo"]);
    for (const part of ["Demo [task outline: accepted]", "u1: Memory [task concepts:u1: accepted]", "o1 [supported] Explain malloc", "c2: Free lists (after: c1)", "Missing objectives", "o2: Explain swapping", "lesson:c2: quote not found"]) {
      expect(out).toContain(part);
    }
    expect(JSON.parse((await cli(["plan", "demo", "--json"])).out).tasks).toHaveLength(3);
  });

  it("submits from a file or stdin, exit 1 when rejected", async () => {
    const file = join(tmp, "r.json");
    writeFileSync(file, '\uFEFF{"a":1}');
    const ok = await cli(["submit", "demo", "outline", file]);
    expect(ok.code).toBe(0);
    expect(ok.calls[0]).toEqual(["submit", "outline", { a: 1 }]);
    const bad = await cli(["submit", "demo", "bad", "-"], { stdin: async () => "{}" });
    expect(bad.code).toBe(1);
    expect(bad.out).toContain("quote not found");
  });

  it("says when a check failed, and keeps the reasons", async () => {
    const failed = await cli(["submit", "demo", "verify:c2", "-"], { stdin: async () => "{}" });
    expect(failed).toMatchObject({ code: 0, out: expect.stringContaining("goes back for repair") });
    expect((await cli(["history", "demo"])).out).toBe("sent_back  verify:c2\n  question:q1: two right answers");
  });

  it("prints message and hint, no stack, exit 1", async () => {
    const r = await cli(["status", "nope"]);
    expect(r).toMatchObject({ code: 1, err: "Error: No course nope.\nRun: skroll list" });
    expect(JSON.parse((await cli(["status", "nope", "--json"])).err).error.code).toBe("no_course");
    for (const argv of [[], ["frob"], ["status"], ["create", "x"], ["list", "--bogus"], ["next", "demo", "--max", "x"]]) {
      const bad = await cli(argv);
      expect(bad.code, argv.join(" ")).toBe(1);
      expect(bad.err).toContain("skroll <command>");
      expect(bad.err).not.toContain("    at ");
    }
    const json = await cli(["submit", "demo", "outline", "-"], { stdin: async () => "{" });
    expect(json.err).toContain("not valid JSON");
    expect((await cli(["--help"])).code).toBe(0);
  });

  it("open serves the build folder, with a token on --lan", async () => {
    const dir = join(tmp, "demo", "build");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.html"), "hi");
    for (const lan of [false, true]) {
      let server!: Server;
      const r = await cli(["open", "demo", "--json", ...(lan ? ["--lan"] : [])], { build: dir, onServe: (s) => (server = s) });
      const url = new URL(JSON.parse(r.out).urls[0]);
      url.hostname = "127.0.0.1";
      expect(await (await fetch(url)).text()).toBe("hi");
      if (lan) {
        expect(url.pathname).toMatch(/^\/[0-9a-f]{32}\/$/);
        expect(r.err).toContain("anyone on this network");
      }
      server.close();
    }
  });

  it("open fails clearly when there is no build", async () => {
    const r = await cli(["open", "demo"]);
    expect(r.err).toContain("skroll build demo");
  });

  it("doctor flags a synced home and needs no engine", async () => {
    const r = await cli(["doctor", "--json"], {
      home: join(tmp, "OneDrive - School", ".skroll"),
      openEngine: () => {
        throw new Error("unused");
      },
    });
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out).find((c: { name: string }) => c.name === "home").ok).toBe(false);
  });
});
