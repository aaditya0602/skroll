import { expect, now, openHome, openLesson, seconds, test, toQuestion } from "./helpers.ts";

test("starts, plays, pauses and seeks", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: /Continue/ }).click();
  const tap = now(page).locator(".tap");
  await expect(tap).toHaveAccessibleName("Pause");
  await expect.poll(() => seconds(page)).toBeGreaterThan(0);

  await tap.click();
  await expect(tap).toHaveAccessibleName("Play");
  const held = await now(page).locator(".scrub b").first().getAttribute("style");
  await page.waitForTimeout(400);
  expect(await now(page).locator(".scrub b").first().getAttribute("style")).toBe(held);

  const bar = now(page).getByRole("slider"), box = (await bar.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
  const total = Number(await bar.getAttribute("aria-valuemax"));
  expect(Math.abs((await seconds(page)) - total * 0.6)).toBeLessThan(3);
  await expect(now(page).locator(".caption")).not.toBeEmpty();

  await bar.press("End");
  await expect(now(page).getByRole("button", { name: "Replay" }).first()).toBeVisible();
});

test("swiping moves on and stops the lesson behind", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect.poll(() => seconds(page)).toBeGreaterThan(0);
  await now(page).locator(".tap").hover();
  await page.mouse.wheel(0, 700);
  await expect(now(page).locator(".question")).toBeVisible();
  const behind = page.locator(".feed-item").first();
  await expect(behind).toHaveAttribute("inert", "");
  await expect(behind.locator(".tap")).toHaveAttribute("aria-label", "Play");
  expect(await page.locator(".feed-item > *").count()).toBeLessThanOrEqual(3);
});

test("a wrong answer explains itself and changes what comes next", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: /Continue/ }).click();
  const before = await page.locator(".feed-item").count();
  await toQuestion(page);
  await expect(now(page).locator(".result")).toHaveCount(0);
  await now(page).locator(".option", { hasText: "The page number" }).click();
  await now(page).getByText("Not sure", { exact: true }).click();
  await now(page).getByRole("button", { name: "Check answer" }).click();
  await expect(now(page).getByRole("heading", { name: "Not quite" })).toBeVisible();
  await expect(now(page).locator(".belief")).toBeVisible();
  await expect.poll(() => page.locator(".feed-item").count()).toBeGreaterThanOrEqual(before);
  await now(page).getByRole("button", { name: "Next lesson" }).click();
  await expect(now(page).getByText("Another way in")).toBeVisible();
});

test("a right answer says so and shows its source", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: /Continue/ }).click();
  await toQuestion(page);
  await now(page).locator(".option", { hasText: "The page offset" }).click();
  await now(page).getByRole("button", { name: "Check answer" }).click();
  await expect(now(page).getByRole("heading", { name: "Correct" })).toBeVisible();
  await now(page).getByRole("button", { name: "Source" }).click();
  await expect(page.getByRole("dialog").locator("blockquote").first()).toBeVisible();
});

test("every typed, matched and ordered question can be answered", async ({ page }) => {
  await openHome(page);
  await openLesson(page, "Semaphores");
  await toQuestion(page);
  await now(page).locator("input.mono").fill("2");
  await now(page).getByRole("button", { name: "Check answer" }).click();
  await expect(now(page).getByRole("heading", { name: "Correct" })).toBeVisible();

  await now(page).getByRole("button", { name: "Back to home" }).click();
  await openLesson(page, "Stack frames");
  await toQuestion(page);
  await now(page).locator("textarea").fill("1 2 3");
  await now(page).getByRole("button", { name: "Check answer" }).click();
  await expect(now(page).getByRole("heading", { name: "Correct" })).toBeVisible();

  await now(page).getByRole("button", { name: "Back to home" }).click();
  await openLesson(page, "Process states");
  await toQuestion(page);
  for (const [i, letter] of [1, 0, 2].entries()) await now(page).locator(".match fieldset").nth(i).locator("label").nth(letter).click();
  await now(page).getByRole("button", { name: "Check answer" }).click();
  await expect(now(page).getByRole("heading", { name: "Correct" })).toBeVisible();
});

test("drawers hold focus, close with Escape and pause the lesson", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect.poll(() => seconds(page)).toBeGreaterThan(0);
  for (const name of ["Source", "Explain more", "Report"]) {
    const opener = now(page).getByRole("button", { name, exact: true });
    await opener.click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await expect(now(page).locator(".tap")).toHaveAttribute("aria-label", "Play");
    for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest("dialog"))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(opener).toBeFocused();
  }
  await now(page).getByRole("button", { name: "Report", exact: true }).click();
  await page.getByLabel("It is confusing").check();
  await page.getByRole("button", { name: "Save report" }).click();
  await expect(page.getByText("The report is kept with your progress")).toBeVisible();
});

test("the map searches, explains what comes first and keeps saved lessons", async ({ page }) => {
  await openHome(page);
  await openLesson(page, "Semaphores");
  await now(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(now(page).getByRole("button", { name: "Saved" })).toBeVisible();
  await now(page).getByRole("button", { name: "Back to home" }).click();
  const tab = page.getByRole("button", { name: "Map", exact: true });
  if (await tab.count()) await tab.click();
  await expect(page.getByRole("heading", { name: "Saved" })).toBeVisible();
  await page.getByRole("searchbox").fill("TLB");
  await expect(page.locator(".concept")).toHaveCount(1);
  await page.locator(".concept").click();
  await expect(page.getByText(/You have not seen .+ yet/)).toBeVisible();
});

test("the lock simulation loses an update, then a lock prevents it", async ({ page }) => {
  await openHome(page);
  await openLesson(page, "Race conditions");
  await now(page).getByRole("button", { name: "Try it" }).click();
  const sheet = page.getByRole("dialog");
  for (const t of [1, 2, 1, 1, 2, 2]) await sheet.getByRole("button", { name: `Step ${t}` }).click();
  await expect(sheet.getByText(/An update is lost/)).toBeVisible();
  await expect(sheet.locator(".goals .done")).toHaveCount(1);
  await sheet.getByRole("radio", { name: "With a lock" }).click();
  for (let i = 0; i < 12; i++) for (const t of [2, 1]) { const b = sheet.locator(".thread .btn").nth(t - 1); if (await b.isEnabled()) await b.click(); }
  await expect(sheet.locator(".goals .done")).toHaveCount(3);
});

test("every simulation opens and responds", async ({ page }) => {
  await openHome(page);
  const cases: [string, string][] = [["Paging", ".bit >> nth=0"], ["Free lists", ".row.wrap .btn >> nth=1"], ["Binary search", ".cells button >> nth=4"], ["Gradient", "text=Take a step"]];
  for (const [concept, control] of cases) {
    await openLesson(page, concept);
    await now(page).getByRole("button", { name: "Try it" }).click();
    const sheet = page.getByRole("dialog"), before = await sheet.locator(".say").textContent();
    await sheet.locator(control).click();
    await expect(sheet.locator(".say")).not.toHaveText(before!);
    await page.keyboard.press("Escape");
    await now(page).getByRole("button", { name: "Back to home" }).click();
  }
});

test("progress survives a reload, moves by export and can be erased", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: /Continue/ }).click();
  await toQuestion(page);
  await now(page).locator(".option", { hasText: "The page offset" }).click();
  await now(page).getByRole("button", { name: "Check answer" }).click();
  await page.reload();
  await expect(page.locator(".counts b").nth(1)).toHaveText("1");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText(/Saved on this device only/)).toBeVisible();
  await page.getByRole("button", { name: "Show export" }).click();
  const text = await page.getByRole("textbox", { name: "Export", exact: true }).inputValue();
  await page.getByRole("button", { name: "Erase progress" }).click();
  await page.getByRole("button", { name: "Erase everything" }).click();
  await expect(page.getByText(/ 0 entries so far/)).toBeVisible();
  await page.getByRole("textbox", { name: "Paste an export" }).fill(text);
  await page.getByRole("button", { name: "Add to my progress" }).click();
  await expect(page.getByText(/^Added \d+ entries/)).toBeVisible();
  await page.getByRole("button", { name: "Home" }).click();
  await expect(page.locator(".counts b").nth(1)).toHaveText("1");
});

test("double speed works on a lesson without sound", async ({ page }) => {
  await openHome(page);
  await page.getByRole("button", { name: /Continue/ }).click();
  await now(page).getByRole("button", { name: "Double speed" }).click();
  const at = () => now(page).locator(".scrub").evaluate((el) => [...el.querySelectorAll("b")].reduce((n, b, i) => n + Number(/scaleX\(([\d.]+)/.exec(b.getAttribute("style")!)![1]) * Number(el.children[i]!.getAttribute("style")!.match(/flex-grow: ([\d.]+)/)![1]), 0));
  const a = await at(), from = Date.now();
  await page.waitForTimeout(1500);
  const ratio = ((await at()) - a) / (Date.now() - from);
  expect(ratio).toBeGreaterThan(1.6);
  expect(ratio).toBeLessThan(2.4);
});

test("reduced motion jumps between steps", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openHome(page);
  await openLesson(page, "Race conditions");
  await now(page).locator(".tap").click();
  await now(page).getByRole("slider").press("ArrowRight");
  const settled = await now(page).locator(".stage-body").innerHTML();
  await now(page).locator(".tap").click();
  await page.waitForTimeout(500);
  await now(page).locator(".tap").click();
  expect(await now(page).locator(".stage-body").innerHTML()).toBe(settled);
});

test("nothing on the main screens is wider than the page or too small to tap", async ({ page }) => {
  await openHome(page);
  const check = (where: string) => page.evaluate((where) => {
    const out: string[] = [], root = document.querySelector("dialog[open]") ?? document.querySelector(".feed-item:not([inert])") ?? document.querySelector(".phone")!;
    if (document.documentElement.scrollWidth > innerWidth) out.push(`${where}: page scrolls sideways`);
    for (const el of root.querySelectorAll<HTMLElement>("button, select, a, [role=slider], input:not([type=radio]):not([type=checkbox]):not([type=file])")) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.height < 43.5 || r.width < 20)) out.push(`${where}: ${el.textContent || el.getAttribute("aria-label")} is ${r.width.toFixed(0)}x${r.height.toFixed(0)}`);
    }
    return out;
  }, where);
  const bad = await check("home");
  await page.getByRole("button", { name: "Settings" }).click();
  bad.push(...(await check("settings")));
  await openLesson(page, "Free lists");
  bad.push(...(await check("reel")));
  await now(page).getByRole("button", { name: "Try it" }).click();
  bad.push(...(await check("sim")));
  await page.keyboard.press("Escape");
  await toQuestion(page);
  bad.push(...(await check("question")));
  expect(bad).toEqual([]);
});
