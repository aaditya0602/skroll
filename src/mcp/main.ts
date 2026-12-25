#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { describeError } from "../cli/workspace.ts";
import { serveHttp } from "./http.ts";
import { createServer } from "./server.ts";

// stdout carries the protocol only.
console.log = console.info = console.debug = console.error;

try {
  const args = process.argv.slice(2);
  const at = args.indexOf("--http");
  const given = at >= 0 && /^\d+$/.test(args[at + 1] ?? "") ? args[at + 1] : undefined;
  const unknown = args.filter((a, i) => !(i === at || (given && i === at + 1)));
  if (unknown.length) throw new Error(`Unknown argument: ${unknown.join(" ")} (usage: [--http [port]])`);

  const { openEngine } = await import("../engine/index.ts");
  const engine = openEngine();
  if (at < 0) {
    await createServer(engine).connect(new StdioServerTransport());
  } else {
    const port = Number(given ?? 3917);
    const token = process.env.SKROLL_TOKEN || randomBytes(24).toString("hex");
    await serveHttp(engine, { port, token });
    console.error(`Skroll MCP on http://127.0.0.1:${port}/mcp`);
    if (!process.env.SKROLL_TOKEN) console.error(`Bearer token: ${token}`);
  }
} catch (e) {
  const { message, hint } = describeError(e);
  console.error([`Error: ${message}`, hint].filter(Boolean).join("\n"));
  process.exitCode = 1;
}
