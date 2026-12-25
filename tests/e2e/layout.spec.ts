/** Measures every beat of every lesson: no text below 11px, outside the stage, in the caption zone or on other text. */
import type { Page } from "@playwright/test";
import { expect, test } from "./helpers.ts";

const audit = (page: Page) => page.evaluate(() => {
  const out = new Set<string>();
  for (const shot of document.querySelectorAll<HTMLElement>(".shot")) {
    const box = shot.getBoundingClientRect(), cap = shot.querySelector(".caption")!.getBoundingClientRect(), id = shot.dataset.shot;
    const shown = (el: Element | null): boolean => !el || el === shot || (Number(getComputedStyle(el).opacity) > 0.05 && shown(el.parentElement));
    const texts = [...shot.querySelectorAll<HTMLElement>(".stage-body tspan, .stage-body .stage-title > span, .stage-body .eq-step")].filter((el) => el.textContent!.trim() && shown(el)).map((el) => {
      const r = el.getBoundingClientRect(), size = Number.parseFloat(getComputedStyle(el).fontSize), svg = el.tagName === "tspan";
      // Line boxes are taller than letters; compare what the eye sees.
      const trim = svg ? r.height * 0.24 : 0;
      return { t: el.textContent!, size, svg, l: r.left - box.left + 1, r: r.right - box.left - 1, top: r.top - box.top + trim, b: r.bottom - box.top - trim, owner: el.parentElement };
    });
    for (const t of texts) {
      if (t.svg && t.size < 10.99) out.add(`${id}: "${t.t}" is ${t.size}px`);
      if (t.l < -1 || t.r > box.width + 1) out.add(`${id}: "${t.t}" leaves the stage`);
      if (t.b > cap.top - box.top + 2) out.add(`${id}: "${t.t}" is in the caption zone`);
    }
    for (const [i, a] of texts.entries()) for (const b of texts.slice(i + 1)) {
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.top, b.top);
      if (w > 2 && h > 2) out.add(`${id}: "${a.t}" touches "${b.t}"`);
    }
  }
  return [...out];
});

const sizes = [[360, 640], [390, 844], [430, 932]] as const;
for (const src of ["/course.json", "demo"]) for (const theme of ["notebook", "poster", "nightboard"]) {
  test(`${src === "demo" ? "demo" : "gallery"} lessons in ${theme}`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "sizes are set by the page itself");
    test.setTimeout(180_000);
    const bad: string[] = [];
    for (const [w, h] of sizes) for (const caps of w === 390 ? [1] : [1, 1.36]) {
      await page.goto(`/tests/player/gallery.html?src=${src}&theme=${theme}&shots=all&w=${w}&h=${h}&caps=${caps}`);
      await page.waitForSelector("body[data-ready] .shot .caption");
      bad.push(...(await audit(page)).map((x) => `${w}x${h}@${caps} ${x}`));
    }
    expect(bad).toEqual([]);
  });
}
