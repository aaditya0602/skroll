/** Draws every frame without a browser: nothing may throw or produce broken numbers. */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ReelStage } from "../../src/player/ReelStage.tsx";
import { lookFor } from "../../src/player/look.ts";
import { beatsOf } from "../../src/player/playback.ts";
import type { CourseBundle, Theme } from "../../src/schema/index.ts";
import { stressBundle } from "./stress.ts";

const gallery = JSON.parse(readFileSync(new URL("../../fixtures/gallery/course.json", import.meta.url), "utf8")) as CourseBundle;
const themes: Theme[] = ["notebook", "poster", "nightboard"];
const draw = (b: CourseBundle, theme: Theme, reduced = false) => {
  for (const reel of b.reels) for (const beat of beatsOf(reel.timeline)) for (const p of [0, 0.04, 0.3, 0.999]) {
    const html = renderToStaticMarkup(<ReelStage reel={reel} t={beat.start + (beat.end - beat.start) * p} look={lookFor(theme, 1)} w={360} h={640} reduced={reduced} />);
    if (/NaN|Infinity|undefined/.test(html)) throw new Error(`${reel.id} scene ${beat.scene} beat ${beat.beat} at ${p}: ${/.{60}(NaN|Infinity|undefined).{20}/.exec(html)?.[0]}`);
  }
};

test.each(themes)("gallery lessons draw in %s", (theme) => draw(gallery, theme), 60_000);
test.each(themes)("lessons at every schema limit draw in %s", async (theme) => draw(await stressBundle(), theme), 60_000);
test("reduced motion draws every beat", () => draw(gallery, "poster", true), 60_000);

test("the same moment always gives the same picture", () => {
  const reel = gallery.reels[0]!, at = () => renderToStaticMarkup(<ReelStage reel={reel} t={9000} look={lookFor("notebook", 0)} w={390} h={844} />);
  expect(at()).toBe(at());
});
