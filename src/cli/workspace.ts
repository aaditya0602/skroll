/** Small helpers shared by the CLI and MCP entry points. */
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SkrollError } from "../engine/api.ts";

export const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
export const playerHtml = join(repoRoot, "dist", "player", "index.html");
export const skrollHome = (): string => resolve(process.env.SKROLL_HOME || join(homedir(), ".skroll"));

/** Message + hint only. Never a stack trace. */
export function describeError(e: unknown): { code: string; message: string; hint: string } {
  if (e instanceof SkrollError) return { code: e.code, message: e.message, hint: e.hint };
  return { code: "error", message: e instanceof Error ? e.message : String(e), hint: "" };
}
