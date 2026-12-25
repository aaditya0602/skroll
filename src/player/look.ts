/** The three looks. A look restyles a scene; it never decides what the scene contains. */
import type { Theme } from "../schema/index.ts";
import type { Face } from "./text.ts";

export type Tone = "a" | "b" | "c" | "neutral";
export interface ToneColors {
  fill: string;
  edge: string;
  text: string;
  /** Colours while highlighted. */
  hotFill: string;
  hotText: string;
}

export interface Look {
  id: Theme;
  bg: string;
  /** Second background tone, for large shapes and blocks. */
  deep: string;
  ink: string;
  muted: string;
  /** Hairlines and rules. */
  rule: string;
  panel: string;
  mark: string;
  markText: string;
  tones: Record<Tone, ToneColors>;
  display: Face;
  label: Face;
  body: Face;
  mono: Face;
  stroke: number;
  /** Ms between items that enter together. */
  stagger: number;
  appear(ms: number): number;
  move(ms: number): number;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const inOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const out = (x: number) => 1 - (1 - x) ** 3;
const backOut = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;
const spring = (x: number) => (x >= 1 ? 1 : 1 - Math.exp(-6.5 * x) * Math.cos(8.5 * x));

const kalam: Face = { family: "Kalam", weight: 700, em: 0.52 };
const archivo = (weight: number, stretch?: "condensed"): Face => ({ family: "Archivo", weight, stretch, em: stretch ? 0.45 : 0.54 });
const fira = (weight: number): Face => ({ family: "Fira Code", weight, em: 0.6 });
const atkinson = (weight: number): Face => ({ family: "Atkinson", weight, em: 0.52 });

const notebook: Look = {
  id: "notebook",
  bg: "#EFF5F4", deep: "#DDE9E8", ink: "#1D3557", muted: "#4B6079", rule: "#B4C7C9", panel: "#FBFDFD", mark: "#C23A28", markText: "#FFFFFF",
  tones: {
    a: { fill: "#D3E5F8", edge: "#1F5FA6", text: "#1D3557", hotFill: "#D3E5F8", hotText: "#1D3557" },
    b: { fill: "#FBE9B4", edge: "#8E6200", text: "#1D3557", hotFill: "#FBE9B4", hotText: "#1D3557" },
    c: { fill: "#D0ECD6", edge: "#1F7A45", text: "#1D3557", hotFill: "#D0ECD6", hotText: "#1D3557" },
    neutral: { fill: "#FFFFFF", edge: "#1D3557", text: "#1D3557", hotFill: "#FFFFFF", hotText: "#1D3557" },
  },
  display: kalam, label: kalam, body: atkinson(450), mono: fira(500),
  stroke: 2, stagger: 130,
  appear: (ms) => inOut(clamp(ms / 560)),
  move: (ms) => inOut(clamp(ms / 760)),
};

const nightTone = (edge: string, fill: string, text = edge): ToneColors => ({ fill, edge, text, hotFill: edge, hotText: "#0E1922" });
const nightboard: Look = {
  id: "nightboard",
  bg: "#15222E", deep: "#1B2B39", ink: "#E8F0F5", muted: "#A3B7C6", rule: "#3A5164", panel: "#1C2D3B", mark: "#F6CF65", markText: "#15222E",
  tones: {
    a: nightTone("#7CC7F2", "#1A3548"),
    b: nightTone("#F6CF65", "#37342A"),
    c: nightTone("#8FD9A8", "#1E3A35"),
    neutral: nightTone("#A3B7C6", "#1E2F3D", "#E8F0F5"),
  },
  display: fira(500), label: fira(500), body: fira(400), mono: fira(450),
  stroke: 1.5, stagger: 90,
  appear: (ms) => out(clamp(ms / 620)),
  move: (ms) => inOut(clamp(ms / 900)),
};

interface Way { bg: string; deep: string; dark: string; a: string; b: string; c: string; paper: string; muted: string }
const WAYS: Way[] = [
  { bg: "#2346E8", deep: "#1A37C4", dark: "#0B1240", a: "#FFD23F", b: "#FFA488", c: "#8CF2C4", paper: "#FFFFFF", muted: "#DDE4FF" },
  { bg: "#CF3517", deep: "#AE2A10", dark: "#2B0903", a: "#FFE05C", b: "#BFE3FF", c: "#CDF7BB", paper: "#FFF6EF", muted: "#FFF3EC" },
  { bg: "#0C5B41", deep: "#084833", dark: "#03211A", a: "#FFD84D", b: "#FFB09A", c: "#A9E8FF", paper: "#F3FFF6", muted: "#CDEBDC" },
  { bg: "#64206B", deep: "#4E1654", dark: "#210524", a: "#FFC94A", b: "#FFA5B6", c: "#8FE8D8", paper: "#FFF3FC", muted: "#F0D3F2" },
];
export const POSTER_WAYS = WAYS.length;
const posters = WAYS.map((c): Look => {
  const tone = (fill: string): ToneColors => ({ fill, edge: fill, text: c.dark, hotFill: c.dark, hotText: fill });
  return {
    id: "poster",
    bg: c.bg, deep: c.deep, ink: "#FFFFFF", muted: c.muted, rule: c.muted, panel: c.deep, mark: c.a, markText: c.dark,
    tones: { a: tone(c.a), b: tone(c.b), c: tone(c.c), neutral: tone(c.paper) },
    display: archivo(900, "condensed"), label: archivo(750), body: archivo(600), mono: fira(600),
    stroke: 4, stagger: 80,
    appear: (ms) => backOut(clamp(ms / 440)),
    move: (ms) => spring(clamp(ms / 720)),
  };
});

/** `index` is the reel's place in the course; it only picks the poster colourway. */
export const lookFor = (theme: Theme, index: number): Look =>
  theme === "notebook" ? notebook : theme === "nightboard" ? nightboard : posters[index % POSTER_WAYS]!;

/** Look as CSS variables, so the HTML parts (questions, drawers, sims) wear the same clothes. */
export function lookVars(l: Look): Record<string, string> {
  const font = (f: Face) => `"${f.family}", system-ui, sans-serif`;
  const vars: Record<string, string> = {
    "--bg": l.bg, "--deep": l.deep, "--ink": l.ink, "--muted": l.muted, "--rule": l.rule, "--panel": l.panel, "--mark": l.mark, "--mark-text": l.markText,
    "--display": font(l.display), "--label": font(l.label), "--body": font(l.body), "--mono": `"${l.mono.family}", ui-monospace, monospace`,
    "--display-weight": String(l.display.weight), "--display-stretch": l.display.stretch ? "75%" : "100%",
  };
  for (const [name, t] of Object.entries(l.tones)) {
    const n = name === "neutral" ? "n" : name;
    vars[`--${n}`] = t.fill;
    vars[`--${n}-edge`] = t.edge;
    vars[`--${n}-text`] = t.text;
  }
  return vars;
}
