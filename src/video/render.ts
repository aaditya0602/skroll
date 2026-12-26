/** Draws every frame of one lesson in a browser and hands them to ffmpeg. 1080 by 1920, the shape phones use. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { availableParallelism } from "node:os";
import type { Browser, Page } from "@playwright/test";
import { SkrollError } from "../engine/api.ts";

const FPS = 30, WIDTH = 405, HEIGHT = 720, SCALE = 1080 / WIDTH;
/** Pages that draw side by side. */
const PAGES = Math.max(2, Math.min(6, availableParallelism() - 2));

export interface VideoJob {
  /** Where the build is being served. */
  url: string;
  reelId: string;
  ms: number;
  audio?: string;
  out: string;
  onProgress?(share: number): void;
}

async function openBrowser(): Promise<Browser> {
  const { chromium } = await import("@playwright/test").catch(() => { throw new SkrollError("no_browser", "Making a video needs Playwright, which is not installed.", "Run `npm install` in the Skroll folder without leaving out the development packages."); });
  for (const channel of [undefined, "msedge", "chrome"]) try { return await chromium.launch({ channel }); } catch { /* try the next one */ }
  throw new SkrollError("no_browser", "No browser was found to draw the video with.", "Install Chrome or Edge, or run `npx playwright install chromium`.");
}

export async function renderVideo({ url, reelId, ms, audio, out, onProgress }: VideoJob): Promise<void> {
  const browser = await openBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: SCALE });
    const painters = await Promise.all(Array.from({ length: PAGES }, async () => painter(await context.newPage(), url, reelId)));
    const total = Math.max(1, Math.round((ms / 1000) * FPS));

    const ff = spawn("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "pipe:0",
      ...(audio ? ["-i", audio, "-c:a", "aac", "-b:a", "128k"] : []),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-vf", "scale=out_range=tv,format=yuv420p", "-t", String(total / FPS), "-movflags", "+faststart", "-f", "mp4", out,
    ], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    let problem = "";
    ff.stderr.on("data", (d) => (problem += d));
    ff.stdin.on("error", () => {}); // an early exit is reported below
    const ended = new Promise<void>((ok, fail) => {
      ff.on("error", () => fail(new SkrollError("no_ffmpeg", "ffmpeg could not be started.", "Install ffmpeg and make sure it is on the PATH. `skroll doctor` checks it.")));
      ff.on("close", (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg failed (exit ${code}): ${problem.trim()}`))));
    });
    const draw = async () => {
      for (let n = 0; n < total; n += PAGES) {
        const frames = await Promise.all(painters.slice(0, total - n).map((paint, i) => paint(((n + i) / FPS) * 1000)));
        for (const frame of frames) if (!ff.stdin.write(frame)) await Promise.race([once(ff.stdin, "drain"), ended]);
        onProgress?.(Math.min(1, (n + PAGES) / total));
      }
      ff.stdin.end();
    };
    await Promise.all([ended, draw()]);
  } finally {
    await browser.close();
  }
}

async function painter(page: Page, url: string, reelId: string) {
  await page.goto(`${url}#film=${reelId}`);
  await page.waitForFunction(() => "skrollFrame" in window, null, { timeout: 20_000 }).catch(() => { throw new SkrollError("old_build", "This build cannot be turned into a video.", "Build the course again, then retry."); });
  let last = "", shot: Buffer;
  return async (t: number) => {
    const now = await page.evaluate((ms) => (window as unknown as { skrollFrame(ms: number): string }).skrollFrame(ms), t);
    if (now !== last) shot = await page.screenshot({ type: "jpeg", quality: 92 });
    last = now;
    return shot;
  };
}
