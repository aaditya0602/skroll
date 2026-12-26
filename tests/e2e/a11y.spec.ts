/** Every screen against the WCAG 2.2 A and AA rules that a program can check, in light and dark, plus zoom and text spacing. */
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, now, openHome, openLesson, test, toQuestion } from "./helpers.ts";

const AXE = readFileSync(new URL("../../node_modules/axe-core/axe.min.js", import.meta.url), "utf8");
interface Finding { id: string; help: string; nodes: { target: string[]; any: { message: string }[] }[] }

async function audit(page: Page, where: string) {
  await page.waitForTimeout(350); // sheets and cards fade in, and half-faded text has no contrast
  if (!(await page.evaluate(() => "axe" in window))) await page.evaluate(AXE);
  const found = await page.evaluate(() => (window as unknown as { axe: { run(root: Document, o: object): Promise<{ violations: Finding[] }> } }).axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return found.violations.flatMap((v) => v.nodes.map((n) => `${where}: ${v.id} at ${n.target.join(" ")} (${n.any[0]?.message ?? v.help})`));
}
const back = async (page: Page) => { await now(page).getByRole("button", { name: "Back to home" }).click(); };

for (const colorScheme of ["light", "dark"] as const) test(`screens, sheets and questions pass in ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await openHome(page);
  const bad = await audit(page, "home");
  await page.getByRole("button", { name: "Plan for an exam" }).click();
  await page.getByLabel("Date of the exam").fill(new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10));
  await page.getByLabel("Minutes a day").fill("5");
  bad.push(...(await audit(page, "exam form")));
  await page.getByRole("button", { name: "Make the plan" }).click();
  await page.getByRole("button", { name: "See every day" }).click();
  await page.locator("summary").first().click();
  bad.push(...(await audit(page, "exam days")));
  await page.keyboard.press("Escape");
  bad.push(...(await audit(page, "home with exam")));

  // One lesson in each look, with its question before and after a wrong answer.
  for (const concept of ["Paging", "TLB", "Free lists"]) {
    await openLesson(page, concept);
    await now(page).locator(".tap").click();
    bad.push(...(await audit(page, `${concept} lesson`)));
    await now(page).getByRole("button", { name: "Save", exact: true }).click();
    for (const name of ["Saved", "Source", "Explain more", "Try it", "Report"]) {
      const b = now(page).getByRole("button", { name, exact: true });
      if (!(await b.count())) continue;
      await b.click();
      bad.push(...(await audit(page, `${concept} ${name}`)));
      await page.keyboard.press("Escape");
    }
    await toQuestion(page);
    bad.push(...(await audit(page, `${concept} question`)));
    const option = now(page).locator(".option, .letters label").last();
    if (await option.count()) {
      await option.click();
      const check = now(page).getByRole("button", { name: "Check answer" });
      if (await check.isEnabled()) { await check.click(); bad.push(...(await audit(page, `${concept} answer`))); }
    }
    await back(page);
  }
  const map = page.getByRole("button", { name: "Map", exact: true });
  if (await map.count()) await map.click();
  if (!(await page.locator(".detail").count())) await page.locator(".concept").first().click();
  bad.push(...(await audit(page, "map")));
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Erase progress" }).click();
  bad.push(...(await audit(page, "settings")));
  expect([...new Set(bad)]).toEqual([]);
});

test("nothing is lost at 320 pixels or with wider text spacing", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "sets its own size");
  await page.setViewportSize({ width: 320, height: 640 });
  await openHome(page);
  await page.addStyleTag({ content: ".page *, .sheet *, .question * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }" });
  const cut = (where: string) => page.evaluate((where) => {
    const root = document.querySelector("dialog[open]") ?? document.querySelector(".feed-item:not([inert])") ?? document.querySelector(".phone")!;
    const out = document.documentElement.scrollWidth > innerWidth ? [`${where}: page scrolls sideways`] : [];
    for (const el of root.querySelectorAll<HTMLElement>("button, label, h1, h2, p, legend, summary, dd")) {
      const r = el.getBoundingClientRect();
      if (r.width && !el.closest(".still, .strip, .sr, .reel-top, .stage") && !el.matches(".sr, .concept") && (r.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== "inline")) out.push(`${where}: "${el.textContent!.slice(0, 40)}" is cut off`);
    }
    return out;
  }, where);
  const bad = await cut("home");
  await page.getByRole("button", { name: "Plan for an exam" }).click();
  bad.push(...(await cut("exam form")));
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Settings" }).click();
  bad.push(...(await cut("settings")));
  await openLesson(page, "Paging");
  await now(page).getByRole("button", { name: "Explain more" }).click();
  bad.push(...(await cut("explain")));
  await page.keyboard.press("Escape");
  await toQuestion(page);
  bad.push(...(await cut("question")));
  expect(bad).toEqual([]);
});

test("a whole session works with the keyboard alone", async ({ page }) => {
  await openHome(page);
  const focus = async (name: RegExp) => { for (let i = 0; i < 60; i++) { await page.keyboard.press("Tab"); if (name.test(await page.evaluate(() => { const e = document.activeElement as HTMLElement; return e.getAttribute("aria-label") ?? e.textContent ?? ""; }))) return; } throw new Error(`${name} cannot be reached with Tab`); };
  await focus(/^Continue/);
  await page.keyboard.press("Enter");
  await expect(now(page).locator(".reel")).toBeVisible();
  await page.keyboard.press("PageDown");
  await expect(now(page).locator(".question")).toBeVisible();
  await now(page).locator(".option input").first().focus();
  await page.keyboard.press("Space");
  await focus(/^Check answer/);
  await page.keyboard.press("Enter");
  await expect(now(page).locator(".result")).toBeFocused();
  await focus(/^(Next lesson|Try a question|Finish)/);
  await page.keyboard.press("Enter");
  await expect(now(page).locator(".question .result")).toHaveCount(0);
});
