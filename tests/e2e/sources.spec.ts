/** The three ways a course reaches the player, and sound. */
import { readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, now, openLesson, seconds, test } from "./helpers.ts";

const course = () => JSON.parse(readFileSync("fixtures/gallery/course.json", "utf8"));
/** Silent MP3: MPEG-1 layer III, 128 kbit/s, 44.1 kHz, empty frames of 26 ms. */
const silentMp3 = (ms: number) => {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc4]);
  return Buffer.concat(Array.from({ length: Math.ceil(ms / 26.12) }, () => frame));
};
const withAudio = () => { const c = course(); for (const r of c.reels) r.audio = `audio/${r.id}.mp3`; return c; };
const spyOnAudio = (page: Page) => page.addInitScript(() => { const Real = window.Audio; window.Audio = class extends Real { constructor() { super(); (window as unknown as { heard: HTMLAudioElement }).heard = this; } } as typeof Audio; });
const heard = (page: Page) => page.evaluate(() => { const a = (window as unknown as { heard: HTMLAudioElement }).heard; return { t: a.currentTime, paused: a.paused, muted: a.muted, rate: a.playbackRate }; });

test("the picture follows the audio clock, and stops with it", async ({ page }) => {
  const c = withAudio();
  await spyOnAudio(page);
  await page.route("**/course.json", (r) => r.fulfill({ json: c }));
  await page.route("**/audio/*.mp3", (r) => r.fulfill({ contentType: "audio/mpeg", body: silentMp3(90_000) }));
  await page.goto("/");
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect.poll(async () => (await heard(page)).t).toBeGreaterThan(1);
  await now(page).locator(".tap").click();
  await expect.poll(async () => (await heard(page)).paused).toBe(true);
  const shown = await now(page).locator(".scrub i").first().evaluate((el) => Number(/scaleX\(([\d.]+)/.exec(el.querySelector("b")!.getAttribute("style")!)![1]));
  const first = c.reels.find((r: { id: string }) => r.id)!.timeline.beatStarts[1][0];
  expect(Math.abs(shown * first - (await heard(page)).t * 1000)).toBeLessThan(200);

  await now(page).getByRole("button", { name: "Turn sound off" }).click();
  expect((await heard(page)).muted).toBe(true);
  await now(page).getByRole("button", { name: "Turn sound on" }).click();
  await now(page).locator(".tap").click();
  await expect.poll(async () => (await heard(page)).paused).toBe(false);
  await page.keyboard.press("PageDown");
  await expect(now(page).locator(".question")).toBeVisible();
  await expect.poll(async () => (await heard(page)).paused).toBe(true);
});

test("double speed doubles sound and picture together, and carries over to the next lesson", async ({ page }) => {
  const c = withAudio();
  await spyOnAudio(page);
  await page.route("**/course.json", (r) => r.fulfill({ json: c }));
  await page.route("**/audio/*.mp3", (r) => r.fulfill({ contentType: "audio/mpeg", body: silentMp3(90_000) }));
  await page.goto("/");
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect.poll(async () => (await heard(page)).t).toBeGreaterThan(0.3);
  const speed = now(page).getByRole("button", { name: "Double speed" });
  await speed.click();
  await expect(speed).toHaveAttribute("aria-pressed", "true");
  expect(await heard(page)).toMatchObject({ rate: 2, paused: false });
  const a = await heard(page), from = Date.now();
  await page.waitForTimeout(1500);
  const b = await heard(page), ratio = (b.t - a.t) / ((Date.now() - from) / 1000);
  expect(ratio).toBeGreaterThan(1.6);
  expect(ratio).toBeLessThan(2.4);
  expect(Math.abs((await seconds(page)) - (await heard(page)).t)).toBeLessThan(1);

  // A new file resets the browser's own rate, so this is where it would be lost.
  await page.reload();
  await openLesson(page, c.concepts[1].title);
  await expect.poll(async () => (await heard(page)).t).toBeGreaterThan(0.3);
  expect((await heard(page)).rate).toBe(2);
  await now(page).getByRole("button", { name: "Double speed" }).click();
  expect((await heard(page)).rate).toBe(1);
});

test("the built file works on its own, opened from disk", async ({ page }, info) => {
  const c = withAudio(), html = readFileSync("dist/player/index.html", "utf8");
  const sounds = Object.fromEntries(c.reels.map((r: { audio: string }) => [r.audio, `data:audio/mpeg;base64,${silentMp3(3000).toString("base64")}`]));
  const script = (id: string, data: unknown) => `<script type="application/json" id="${id}">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`;
  const at = html.search(/<script\b[^>]*\btype=["']?module/i);
  const file = info.outputPath("course.html");
  writeFileSync(file, html.slice(0, at) + script("skroll-course", c) + script("skroll-audio", sounds) + html.slice(at));
  await spyOnAudio(page);
  await page.goto(`file:///${file.replaceAll("\\", "/")}`);
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect.poll(async () => (await heard(page)).t).toBeGreaterThan(0.3);
});

test("an MCP host can hand over the course and its audio", async ({ page }) => {
  const c = withAudio();
  await spyOnAudio(page);
  await page.route("**/host.html", (r) => r.fulfill({ contentType: "text/html", body: `<!DOCTYPE html><style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><script>
    const course = ${JSON.stringify(c).replaceAll("<", "\\u003c")}, sound = "data:audio/mpeg;base64,${silentMp3(4000).toString("base64")}";
    window.calls = [];
    addEventListener("message", (e) => {
      const m = e.data, reply = (result) => e.source.postMessage({ jsonrpc: "2.0", id: m.id, result }, "*");
      if (m.method === "ui/initialize") reply({ protocolVersion: m.params.protocolVersion, hostInfo: { name: "test", version: "1" }, hostCapabilities: { serverTools: {} }, hostContext: {} });
      if (m.method === "ui/notifications/initialized") e.source.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { content: [], structuredContent: { courseId: course.courseId, bundle: course } } }, "*");
      if (m.method === "tools/call") { calls.push(m.params); reply({ content: [], structuredContent: { dataUri: sound } }); }
    });</script><iframe src="/"></iframe>` }));
  await page.goto("/host.html");
  const app = page.frameLocator("iframe");
  await app.getByRole("button", { name: /Continue/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { calls: { name: string }[] }).calls.length)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { calls: unknown[] }).calls[0])).toMatchObject({ name: "skroll_get_audio", arguments: { courseId: c.courseId } });
  await expect(app.locator(".feed-item:not([inert]) .tap")).toHaveAttribute("aria-label", "Pause");
});

test("a missing course gets a plain explanation", async ({ page }) => {
  await page.route("**/course.json", (r) => r.fulfill({ contentType: "text/html", body: "<!DOCTYPE html>" }));
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("There is no course here yet");
});

test("a unit without lessons is listed but cannot be started", async ({ page }) => {
  const c = course();
  const waiting = new Set(c.concepts.filter((x: { unitId: string }) => x.unitId === "methods").map((x: { id: string }) => x.id));
  c.reels = c.reels.filter((r: { conceptId: string }) => !waiting.has(r.conceptId));
  c.questions = c.questions.filter((q: { conceptId: string }) => !waiting.has(q.conceptId));
  await page.route("**/course.json", (r) => r.fulfill({ json: c }));
  await page.goto("/");
  await expect(page.getByRole("option", { name: "Search and learning (not built yet)" })).toBeDisabled();
  await expect(page.getByRole("option", { name: "Memory", exact: true })).toBeEnabled();
});
