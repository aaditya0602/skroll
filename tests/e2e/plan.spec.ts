/** Exam plan, notes, reports and what changed between versions. */
import { type Page } from "@playwright/test";
import { expect, now, openHome, openLesson, test, toQuestion } from "./helpers.ts";

const NOW = new Date(2027, 1, 1, 10);
const quote = "The final is on 9 February 2027.";
/** The gallery course, changed on its way to the page. */
async function course(page: Page, change: (b: any) => void) {
  await page.route("**/course.json", async (route) => {
    const res = await route.fetch(), b = await res.json();
    change(b);
    await route.fulfill({ response: res, json: b });
  });
}
const withDate = (b: any) => { b.dates = [{ label: "Final exam", date: "2027-02-09", kind: "exam", evidence: [{ chunkId: b.sources[0].chunkId, quote }] }]; };

test("an exam date from the files becomes a daily plan", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await course(page, withDate);
  await openHome(page);
  await expect(page.getByText(/Your files mention Final exam/)).toBeVisible();
  await page.getByRole("button", { name: "Plan for an exam" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("Date of the exam")).toHaveValue("2027-02-09");
  await expect(sheet.getByText(quote)).toBeVisible();
  await sheet.getByLabel("Concurrency").uncheck();
  await sheet.getByRole("button", { name: "Make the plan" }).click();
  await expect(page.getByRole("heading", { name: "Final exam is in 8 days" })).toBeVisible();
  await expect(page.getByText(/Today: 1 new\. So far you have practiced 0 of 6 topics/)).toBeVisible();

  await page.getByRole("button", { name: "See every day" }).click();
  await expect(sheet.locator(".days li")).toHaveCount(8);
  await sheet.locator("summary").first().click();
  await expect(sheet.getByText(/^New:/).first()).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /Study today's plan/ }).click();
  await expect(now(page).locator(".reel")).toBeVisible();
  await expect(page.locator(".feed-item")).toHaveCount(3); // one lesson, its question, the stop
  await now(page).getByRole("button", { name: "Back to home" }).click();

  // It is still there after a reload, and can be taken away again.
  await page.reload();
  await page.getByRole("button", { name: "Change" }).click();
  await expect(sheet.getByLabel("Concurrency")).not.toBeChecked();
  await sheet.getByRole("button", { name: "Remove the exam" }).click();
  await expect(page.getByRole("heading", { name: "Exam coming up?" })).toBeVisible();
});

test("too little time is said plainly", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await openHome(page);
  await page.getByRole("button", { name: "Plan for an exam" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: "Make the plan" })).toBeDisabled();
  await sheet.getByLabel("Date of the exam").fill("2027-02-02");
  await sheet.getByLabel("Minutes a day").fill("5");
  await sheet.getByRole("button", { name: "Make the plan" }).click();
  await expect(page.getByRole("heading", { name: "Your exam is tomorrow" })).toBeVisible();
  await expect(page.getByText(/will not fit at 5 minutes a day.+About \d+ minutes a day would cover everything/)).toBeVisible();
});

test("a saved lesson keeps a note, and saved lessons make a session", async ({ page }) => {
  await openHome(page);
  const map = async () => { await now(page).getByRole("button", { name: "Back to home" }).click(); const tab = page.getByRole("button", { name: "Map", exact: true }); if (await tab.count()) await tab.click(); };
  await openLesson(page, "Semaphores");
  await now(page).getByRole("button", { name: "Save", exact: true }).click();
  await now(page).getByRole("button", { name: "Saved" }).click();
  await page.getByLabel("Your note").fill("Ask about the order of the two waits.");
  await page.getByRole("button", { name: "Save note" }).click();
  await map();
  await expect(page.locator(".lesson .note")).toHaveText("Ask about the order of the two waits.");
  await openLesson(page, "Paging");
  await now(page).getByRole("button", { name: "Save", exact: true }).click();
  await map();
  await page.getByRole("button", { name: "Study all 2 saved lessons" }).click();
  await expect(page.locator(".feed-item")).toHaveCount(5);
  await now(page).getByRole("button", { name: "Saved" }).click();
  await page.getByRole("button", { name: "Remove from saved" }).click();
  await expect(now(page).getByRole("button", { name: "Save", exact: true })).toBeVisible();
});

test("a question can be reported, and reports are handed over in one piece", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => { (window as any).copied = t; } } }));
  await openHome(page);
  await page.getByRole("button", { name: /Continue/ }).click();
  await toQuestion(page);
  await now(page).getByRole("button", { name: "Report this question" }).click();
  await page.getByLabel("More than one answer is right").check();
  await page.getByRole("button", { name: "Save report" }).click();
  await page.getByRole("button", { name: "Back to the question" }).click();
  await now(page).getByRole("button", { name: "Back to home" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Copy for your assistant" }).click();
  await expect(page.getByText("Copied. Paste it into your chat.")).toBeVisible();
  expect(await page.evaluate(() => (window as any).copied)).toMatch(/Skroll course "[\w-]+":\n- [\w-]+ \(".+"\): About this question\. More than one answer is right\./);
});

test("a question to the assistant carries the lesson's sources, even where copying is blocked", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) } }));
  await openHome(page);
  await openLesson(page, "Paging");
  await now(page).getByRole("button", { name: "Explain more" }).click();
  await page.getByLabel("Ask your assistant").fill("Why is the offset not translated?");
  await page.getByRole("button", { name: "Copy question with sources" }).click();
  await expect(page.getByLabel("Text to copy")).toHaveValue(/My question: Why is the offset not translated\?[^]+\n> .+\(.+\)/);
});

test("home lists lessons that changed since the learner started, until they are watched", async ({ page }) => {
  let version = 1;
  await course(page, (b) => { b.version = version; if (version > 1) b.reels.find((r: any) => r.conceptId === "paging" && r.role === "core").since = version; });
  await openHome(page);
  await openLesson(page, "Paging");
  await expect(now(page).locator(".tap")).toHaveAccessibleName("Pause");
  await expect(page.getByRole("heading", { name: "New since you started" })).toHaveCount(0);
  version = 2;
  await page.reload();
  await expect(page.getByRole("heading", { name: "New since you started" })).toBeVisible();
  await page.getByRole("button", { name: /Rewritten/ }).click();
  await expect(now(page).locator(".tap")).toHaveAccessibleName("Pause");
  await now(page).getByRole("button", { name: "Back to home" }).click();
  await expect(page.getByRole("heading", { name: "New since you started" })).toHaveCount(0);
});
