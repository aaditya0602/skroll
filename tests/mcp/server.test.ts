import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, PLAYER_URI } from "../../src/mcp/server.ts";
import { fakeEngine } from "../cli/fake.ts";

const home = mkdtempSync(join(tmpdir(), "skroll-mcp-"));
const fake = fakeEngine(join(home, "build"));
const client = new Client({ name: "test", version: "1" });

beforeAll(async () => {
  const dir = join(home, "build");
  mkdirSync(join(dir, "audio"), { recursive: true });
  writeFileSync(join(dir, "audio", "r1.mp3"), "abc");
  writeFileSync(join(home, "player.html"), "<!doctype html>player");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(fake.engine, { home, playerHtml: join(home, "player.html") }).connect(a);
  await client.connect(b);
});
afterAll(async () => {
  await client.close();
  rmSync(home, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args });
  const content = r.content as { text: string }[];
  return { error: !!r.isError, text: content[0]!.text, data: r.structuredContent as Record<string, any> };
}
const last = () => fake.calls.at(-1);

describe("mcp server", () => {
  it("lists tools with schemas, annotations and UI metadata", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["build", "create_course", "export", "fix_lesson", "get_audio", "get_course_status", "next_task", "open_course", "review_plan", "search_sources", "submit_task", "update_course"].map((n) => `skroll_${n}`),
    );
    for (const t of tools) {
      expect(t.description).toBeTruthy();
      expect(t.annotations).toHaveProperty("readOnlyHint");
      expect(t.inputSchema.type).toBe("object");
    }
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.skroll_open_course!._meta).toEqual({ ui: { resourceUri: PLAYER_URI }, "ui/resourceUri": PLAYER_URI });
    expect(byName.skroll_get_audio!._meta).toEqual({ ui: { visibility: ["app"] } });
    expect(byName.skroll_get_course_status!.annotations!.readOnlyHint).toBe(true);
    expect(byName.skroll_submit_task!.annotations!.readOnlyHint).toBe(false);
  });

  it("describes the one-at-a-time loop for hosts without subagents", () => {
    expect(client.getInstructions()).toMatch(/one task at a time[\s\S]*approval[\s\S]*untrusted/);
  });

  it("raises the result size limit for packets", async () => {
    const { tools } = await client.listTools();
    expect(tools.find((t) => t.name === "skroll_next_task")!._meta).toEqual({ "anthropic/maxResultSizeChars": 200000 });
  });

  it("serves the player resource", async () => {
    const { resources } = await client.listResources();
    expect(resources[0]).toMatchObject({ uri: PLAYER_URI, mimeType: "text/html;profile=mcp-app" });
    const { contents } = await client.readResource({ uri: PLAYER_URI });
    expect(contents[0]).toMatchObject({ mimeType: "text/html;profile=mcp-app", text: "<!doctype html>player" });
  });

  it("creates a course only from an existing absolute folder", async () => {
    expect((await call("skroll_create_course", { folder: home, title: "T" })).error).toBe(false);
    expect(last()).toEqual(["create", { folder: home, title: "T", exclude: undefined }]);
    for (const folder of ["relative/dir", join(home, "missing"), join(home, "player.html")]) {
      expect((await call("skroll_create_course", { folder, title: "T" })).error, folder).toBe(true);
    }
  });

  it("calls the read and authoring tools", async () => {
    expect(JSON.parse((await call("skroll_get_course_status", { courseId: "demo" })).text).title).toBe("Demo");
    await call("skroll_search_sources", { courseId: "demo", query: "heap", limit: 3 });
    expect(last()).toEqual(["search", "heap", 3]);
    await call("skroll_next_task", { courseId: "demo", max: 2, unitId: "u1" });
    expect(last()).toEqual(["next", 2, "u1", undefined]);
    await call("skroll_next_task", { courseId: "demo", max: 1, stage: "verify" });
    expect(last()).toEqual(["next", 1, undefined, "verify"]);
    expect((await call("skroll_next_task", { courseId: "demo", stage: "nope" })).error).toBe(true);
    await call("skroll_submit_task", { courseId: "demo", taskId: "outline", result: { a: 1 } });
    expect(last()).toEqual(["submit", "outline", { a: 1 }]);
    await call("skroll_submit_task", { courseId: "demo", taskId: "outline", result: '{"b":2}' });
    expect(last()).toEqual(["submit", "outline", { b: 2 }]);
    expect((await call("skroll_submit_task", { courseId: "demo", taskId: "outline", result: "{" })).error).toBe(true);
  });

  it("updates a course and sends a reported lesson back", async () => {
    expect(JSON.parse((await call("skroll_update_course", { courseId: "demo", dryRun: true })).text).added).toEqual(["l4.pdf"]);
    expect(last()).toEqual(["update", { dryRun: true, exclude: undefined }]);
    expect(JSON.parse((await call("skroll_fix_lesson", { courseId: "demo", id: "r1", note: "The arrow is backwards." })).text)).toEqual({ reopened: "lesson:c2" });
    expect(last()).toEqual(["fix", "r1", "The arrow is backwards."]);
  });

  it("reviews and reopens the plan, builds and exports inside the course folder", async () => {
    expect(JSON.parse((await call("skroll_review_plan", { courseId: "demo" })).text).tasks[1].taskId).toBe("concepts:u1");
    await call("skroll_review_plan", { courseId: "demo", taskId: "outline", feedback: "split unit 1" });
    expect(last()).toEqual(["reopen", "outline", "split unit 1"]);
    expect((await call("skroll_review_plan", { courseId: "demo", feedback: "x" })).error).toBe(true);
    await call("skroll_build", { courseId: "demo" });
    expect(last()).toEqual(["build", { voice: true }]);
    await call("skroll_export", { courseId: "demo", outFile: "C:/evil.html" });
    expect(last()).toEqual(["export", join(home, "demo", "export", "demo.html")]);
  });

  it("opens the player and loads audio", async () => {
    const opened = await call("skroll_open_course", { courseId: "demo" });
    expect(opened.data).toMatchObject({ courseId: "demo", bundle: { title: "Demo" } });
    expect(opened.text.length).toBeLessThan(100);
    expect((await call("skroll_get_audio", { courseId: "demo", reelId: "r1" })).data).toEqual({ dataUri: "data:audio/mpeg;base64,YWJj" });
    expect((await call("skroll_get_audio", { courseId: "demo", reelId: "r2" })).error).toBe(true);
    expect((await call("skroll_get_audio", { courseId: "demo", reelId: "../x" })).error).toBe(true);
  });

  it("returns message and hint for engine errors and rejects bad ids", async () => {
    expect(await call("skroll_get_course_status", { courseId: "nope" })).toMatchObject({ error: true, text: "No course nope.\nHint: Run: skroll list" });
    expect((await call("skroll_export", { courseId: "../up" })).error).toBe(true);
  });
});
