import { type Page, test as base, expect } from "@playwright/test";

/** Fails a test on any console error, uncaught error or request to another host. */
export const test = base.extend<{ quiet: void }>({
  quiet: [async ({ page }, use) => {
    const bad: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") bad.push(m.text()); });
    page.on("pageerror", (e) => bad.push(e.message));
    page.on("request", (r) => { const u = new URL(r.url()); if (/^(https?|wss?):$/.test(u.protocol) && u.hostname !== "localhost") bad.push(`external request: ${r.url()}`); });
    await use();
    expect(bad).toEqual([]);
  }, { auto: true }],
});
export { expect };

/** Things on the card that is on screen, not on its hidden neighbours. */
export const now = (page: Page) => page.locator(".feed-item:not([inert])");
export const seconds = (page: Page) => now(page).getByRole("slider", { name: "Position in lesson" }).getAttribute("aria-valuenow").then(Number);

export async function openHome(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Continue/ })).toBeVisible();
}
/** Opens a lesson from the map, which is a tab on phones and always there on desktop. */
export async function openLesson(page: Page, concept: string) {
  await page.locator(".tabs").waitFor(); // right after a reload there is nothing yet
  const tab = page.getByRole("button", { name: "Map", exact: true });
  if (await tab.count()) await tab.click();
  await page.locator(".concept", { hasText: concept }).click();
  await page.locator(".detail .lesson").first().click();
  await expect(now(page).locator(".reel")).toBeVisible();
}
export async function toQuestion(page: Page) {
  await page.keyboard.press("PageDown");
  await expect(now(page).locator(".question")).toBeVisible();
}
