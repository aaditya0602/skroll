import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { expect, test } from "./helpers.ts";
import { renderVideo } from "../../src/video/render.ts";

test("a lesson becomes a video file", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "one size only");
  const url = `${info.project.use.baseURL}/`, out = info.outputPath("film.mp4");
  await page.goto(url);
  const reelId = await page.evaluate(async () => (await (await fetch("/course.json")).json()).reels[0].id as string);
  await renderVideo({ url, reelId, ms: 1000, out });
  const probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,nb_frames", "-of", "csv=p=0", out], { encoding: "utf8" });
  expect(probe.trim()).toBe("1080,1920,30");
  expect(statSync(out).size).toBeGreaterThan(10_000); // an empty page compresses to almost nothing
});
