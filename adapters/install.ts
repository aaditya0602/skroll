/** Installs the Claude Code skill and specialist agents. Usage: node adapters/install.ts [--force] */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
export const AGENTS = ["skroll-planner", "skroll-lesson-writer", "skroll-quiz-writer", "skroll-checker"];

export function install(o: { home?: string; repo?: string; force?: boolean } = {}) {
  const repo = resolve(o.repo ?? repoRoot).replaceAll("\\", "/");
  const claude = join(o.home ?? homedir(), ".claude");
  const files = [
    ["skills/skroll/SKILL.md", join(claude, "skills", "skroll", "SKILL.md")],
    ...AGENTS.map((a) => [`agents/${a}.md`, join(claude, "agents", `${a}.md`)]),
  ].map(([from, to]) => {
    const source = readFileSync(new URL(`./claude/${from}`, import.meta.url), "utf8");
    return { to: to!, content: source.replaceAll("{{SKROLL_REPO}}", () => repo) };
  });
  // Check everything before writing anything.
  const clash = files.filter((f) => existsSync(f.to) && readFileSync(f.to, "utf8") !== f.content);
  if (!o.force && clash.length) {
    throw new Error(`Different files already exist:\n  ${clash.map((f) => f.to).join("\n  ")}\nRe-run with --force to overwrite them.`);
  }
  for (const f of files) {
    mkdirSync(join(f.to, ".."), { recursive: true });
    writeFileSync(f.to, f.content);
  }
  const mcpCommand = `claude mcp add --scope user skroll -- node --disable-warning=ExperimentalWarning "${repo}/src/mcp/main.ts"`;
  return { files: files.map((f) => f.to), mcpCommand };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { files, mcpCommand } = install({ force: process.argv.includes("--force") });
    console.log(`Installed:\n  ${files.join("\n  ")}\nThe specialist agents need the MCP server. Add it with:\n  ${mcpCommand}`);
  } catch (e) {
    console.error(`Error: ${(e as Error).message}`);
    process.exitCode = 1;
  }
}
