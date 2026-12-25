#!/usr/bin/env node
import { run } from "./cli.ts";

process.exitCode = await run(process.argv.slice(2), {
  // Loaded lazily so `doctor` and usage errors work even if the engine cannot load.
  openEngine: async () => (await import("../engine/index.ts")).openEngine(),
});
