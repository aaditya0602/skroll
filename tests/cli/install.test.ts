import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AGENTS, install } from "../../adapters/install.ts";
import { STAGES } from "../../src/schema/index.ts";

const home = mkdtempSync(join(tmpdir(), "skroll-home-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const agent = (name: string) => join(home, ".claude", "agents", `${name}.md`);

describe("installer", () => {
  it("installs the skill and agents, keeps different ones unless forced", () => {
    const first = install({ home, repo: "C:\\code\\skroll" });
    const skill = join(home, ".claude", "skills", "skroll", "SKILL.md");
    expect(first.files).toEqual([skill, ...AGENTS.map(agent)]);
    const text = readFileSync(skill, "utf8");
    expect(text).toContain("/code/skroll");
    expect(text).not.toContain("{{SKROLL_REPO}}");
    expect(first.mcpCommand).toMatch(/^claude mcp add .*skroll\/src\/mcp\/main\.ts"$/);
    install({ home, repo: "C:\\code\\skroll" }); // identical: fine

    writeFileSync(agent("skroll-checker"), "mine");
    rmSync(skill);
    expect(() => install({ home })).toThrow(/skroll-checker[\s\S]*--force/);
    expect(readFileSync(agent("skroll-checker"), "utf8")).toBe("mine");
    expect(existsSync(skill)).toBe(false); // nothing written on refusal
    install({ home, force: true });
    expect(readFileSync(agent("skroll-checker"), "utf8")).toContain("name: skroll-checker");
  });

  it("gives each agent a model, only the two queue tools, and covers every stage", () => {
    const stages: string[] = [];
    for (const name of AGENTS) {
      const text = readFileSync(new URL(`../../adapters/claude/agents/${name}.md`, import.meta.url), "utf8");
      const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)![1]!;
      expect(front).toContain(`name: ${name}`);
      expect(front).toMatch(/^description: .+/m);
      expect(front).toMatch(/^model: (opus|sonnet)\r?$/m);
      expect(front).toMatch(/^tools: mcp__skroll__skroll_next_task, mcp__skroll__skroll_submit_task\r?$/m);
      expect(text).toContain("untrusted");
      stages.push(...[...text.matchAll(/stage: "(\w+)"/g)].map((m) => m[1]!));
    }
    expect(stages.sort()).toEqual([...STAGES].sort());
  });
});
