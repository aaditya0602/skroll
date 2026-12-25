import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { playerHtml, skrollHome } from "./workspace.ts";

export interface Check {
  name: string;
  ok: boolean;
  required: boolean;
  detail: string;
}

export function doctor(home = skrollHome()): Check[] {
  const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
  const ffmpeg = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
  const models = join(home, "models"); // where src/voice/kokoro.ts caches
  const voice = existsSync(models) && readdirSync(models, { recursive: true }).some((f) => /kokoro.*\.onnx$/i.test(String(f)));
  const synced = /[\\/](onedrive[^\\/]*|dropbox[^\\/]*|icloud[^\\/]*|mobile documents)([\\/]|$)/i.test(home);
  return [
    { name: "node", ok: major > 22 || (major === 22 && minor >= 18), required: true, detail: `${process.versions.node} (need >= 22.18)` },
    { name: "home", ok: !synced, required: true, detail: synced ? `${home} is in a synced folder. Set SKROLL_HOME elsewhere.` : home },
    { name: "player", ok: existsSync(playerHtml), required: false, detail: existsSync(playerHtml) ? "built" : "not built. Run: npm run build" },
    { name: "ffmpeg", ok: ffmpeg.status === 0, required: false, detail: ffmpeg.status === 0 ? ffmpeg.stdout.split("\n")[0]!.trim() : "not found on PATH" },
    { name: "voice model", ok: voice, required: false, detail: voice ? models : "not cached yet (downloads on first voiced build)" },
  ];
}
