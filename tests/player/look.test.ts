import { expect, test } from "vitest";
import { itemLook } from "../../src/player/app-state.ts";
import { POSTER_WAYS, type Look, lookFor } from "../../src/player/look.ts";
import type { CourseBundle } from "../../src/schema/index.ts";
import type { FeedItem } from "../../src/learning/api.ts";

const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => { const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

const looks: [string, Look][] = [["notebook", lookFor("notebook", 0)], ["nightboard", lookFor("nightboard", 0)], ...Array.from({ length: POSTER_WAYS }, (_, i): [string, Look] => [`poster ${i}`, lookFor("poster", i)])];

test.each(looks)("%s text meets AA contrast", (_, l) => {
  const pairs: [string, string, string][] = [
    ["ink", l.ink, l.bg], ["ink on panel", l.ink, l.panel], ["ink on deep", l.ink, l.deep], ["muted", l.muted, l.bg], ["muted on panel", l.muted, l.panel], ["mark label", l.markText, l.mark],
    ...Object.entries(l.tones).flatMap(([n, t]): [string, string, string][] => [[n, t.text, t.fill], [`${n} highlighted`, t.hotText, t.hotFill]]),
  ];
  // Red and yellow marks are also used as text on the notebook and night board.
  if (l.id !== "poster") pairs.push(["mark", l.mark, l.bg]);
  expect(pairs.filter(([, a, b]) => contrast(a, b) < 4.5).map(([n, a, b]) => `${n} ${contrast(a, b).toFixed(2)}`)).toEqual([]);
});

test("a question never wears the look of the lesson next to it", () => {
  const themes = ["notebook", "poster", "nightboard"] as const;
  const b = { reels: themes.map((theme) => ({ id: theme, theme })) } as unknown as CourseBundle;
  for (const before of themes) for (const after of themes) for (const pad of [0, 1, 2]) {
    const items = [...Array(pad).fill({ kind: "question", questionId: "p", why: "practice" }), { kind: "reel", reelId: before, why: "new" }, { kind: "question", questionId: "q", why: "practice" }, { kind: "reel", reelId: after, why: "new" }] as FeedItem[];
    const look = itemLook(b, items, pad + 1).id;
    expect(look).not.toBe(before);
    expect(look).not.toBe(after);
  }
});
