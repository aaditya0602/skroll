/** One frame of a reel. Pure: the same reel, time and size always give the same picture. */
import { useMemo } from "react";
import type { Reel } from "../schema/index.ts";
import { clamp } from "./geometry.ts";
import type { Look } from "./look.ts";
import { captionPages, locate } from "./playback.ts";
import { SceneView } from "./scenes/index.tsx";
import { cssFont, fit } from "./text.ts";

export const TOP = 54, BOTTOM = 86, SIDE = 18;
/** The corner under the speed button: titles stop beside it, scenes without a title start below it. */
const CORNER = { w: 38, h: 30 };
const CAPTION = { notebook: 17, poster: 17, nightboard: 14.5 };

export interface StageProps { reel: Reel; t: number; look: Look; w: number; h: number; captionScale?: number; reduced?: boolean }

export function ReelStage({ reel, t, look, w, h, captionScale = 1, reduced = false }: StageProps) {
  const at = locate(reel.timeline, t);
  const scene = reel.scenes[at.scene]!, beat = scene.beats[at.beat]!;
  const frame = { beat: at.beat, p: reduced ? 1 : at.p, ms: reduced ? Infinity : at.ms };
  const inner = w - SIDE * 2;

  const size = CAPTION[look.id] * captionScale, capH = Math.round(size * 1.4 * 3 + 10);
  const pages = useMemo(() => captionPages(beat.say, inner - 2, size, look.body), [beat, inner, size, look]);

  const title = "title" in scene ? scene.title : "";
  const poster = look.id === "poster", hand = look.id === "notebook";
  const titleLh = poster ? 0.96 : 1.18;
  const head = title ? fit(title, { w: inner - CORNER.w, max: poster ? 38 : hand ? 26 : 19, min: 15, face: look.display, lines: 2, lh: titleLh, balance: true }) : null;
  const titleH = head ? head.lines.length * head.size * titleLh + (poster ? 14 : hand ? 20 : 22) : CORNER.h;
  const dh = h - TOP - BOTTOM - capH - titleH - 12;
  const enter = reduced || at.beat > 0 || at.scene === 0 ? 1 : clamp(at.ms / 420);
  const titleK = frame.beat > 0 ? 1 : clamp(look.appear(frame.ms));

  return (
    <div className={`stage stage-${look.id}`} style={{ width: w, height: h, background: look.bg, color: look.ink }}>
      <Backdrop look={look} w={w} h={h} scene={at.scene} k={at.beat > 0 ? 1 : look.move(frame.ms)} />
      <div className="stage-body" style={{ left: SIDE, top: TOP + (head ? 0 : CORNER.h), width: inner, ...entrance(look, enter, h) }}>
        {head && (
          <h2 className="stage-title" style={{ height: titleH, font: cssFont(look.display, head.size), lineHeight: titleLh, letterSpacing: poster ? "-0.015em" : undefined, opacity: titleK }}>
            {head.lines.map((l, i) => <span key={i}>{l}</span>)}
            {hand && <svg aria-hidden="true" width={inner} height="10" style={{ position: "absolute", left: 0, bottom: 7 }}><path d={`M2 5C${inner * 0.12} 1 ${inner * 0.24} 8 ${inner * 0.38} 4`} fill="none" stroke={look.mark} strokeWidth="2.4" strokeLinecap="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - (frame.beat ? 1 : clamp((frame.ms - 300) / 500))} /></svg>}
            {look.id === "nightboard" && <i aria-hidden="true" style={{ transform: `scaleX(${titleK})` }} />}
          </h2>
        )}
        <SceneView scene={scene} mathml={reel.mathml[String(at.scene)]} frame={frame} look={look} w={inner} h={dh} seed={`${reel.id}${at.scene}`} />
      </div>
      <Caption pages={pages} p={reduced ? 1 : at.p} raw={at.p} look={look} size={size} style={{ left: SIDE, bottom: BOTTOM, width: inner, height: capH }} />
    </div>
  );
}

/** How a new scene arrives: the notebook turns a page, the poster slams in, the night board fades up. */
function entrance(look: Look, k: number, h: number) {
  if (k >= 1) return {};
  const e = 1 - (1 - k) ** 3;
  if (look.id === "notebook") return { transform: `translateX(${(1 - e) * 42}px)`, opacity: e };
  if (look.id === "poster") return { clipPath: `inset(${(1 - e) * h * 0.7}px -40px -40px -40px)` };
  return { opacity: e };
}

function Caption({ pages, p, raw, look, size, style }: { pages: string[][]; p: number; raw: number; look: Look; size: number; style: React.CSSProperties }) {
  // Speech fills most of the beat; the rest is a breath. Word times follow letter counts.
  const spoken = clamp((p === 1 ? raw : p) / 0.94);
  const total = pages.flat().join(" ").length;
  let page = 0, seen = 0;
  const lengths = pages.map((x) => x.join(" ").length + 1);
  while (page < pages.length - 1 && spoken * total >= seen + lengths[page]!) seen += lengths[page++]!;
  let at = seen;
  return (
    <p className="caption" style={{ ...style, font: cssFont(look.body, size), lineHeight: 1.4 }}>
      {pages[page]!.map((line, i) => (
        <span className="line" key={`${page}-${i}`}>
          {line.split(" ").map((word, j) => {
            const start = at;
            at += word.length + 1;
            const now = raw < 1 && spoken * total >= start && spoken * total < at;
            return <span key={j}>{j > 0 && " "}<span className={now ? "word now" : "word"}>{word}</span></span>;
          })}
        </span>
      ))}
    </p>
  );
}

function Backdrop({ look, w, h, scene, k }: { look: Look; w: number; h: number; scene: number; k: number }) {
  if (look.id === "poster") {
    // One big flat shape per scene, sliding to a new corner.
    const spots = [[1.02, 0.2, 0.62], [-0.06, 0.92, 0.6], [1.0, 0.86, 0.7], [0.02, 0.12, 0.5], [0.5, 1.05, 0.72], [1.05, 0.5, 0.55]] as const;
    const b = spots[scene % spots.length]!, a = spots[(scene + spots.length - 1) % spots.length]!;
    const mix = (i: 0 | 1 | 2) => a[i] + (b[i] - a[i]) * (scene ? k : 1);
    const r = Math.max(1, mix(2) * w);
    return <svg className="backdrop" width={w} height={h} aria-hidden="true"><circle cx={mix(0) * w} cy={mix(1) * h} r={r} fill={look.deep} opacity={0.75} /></svg>;
  }
  const id = `bg-${look.id}`, cell = look.id === "notebook" ? 22 : 24;
  return (
    <svg className="backdrop" width={w} height={h} aria-hidden="true">
      <defs>
        <pattern id={id} width={cell} height={cell} patternUnits="userSpaceOnUse">
          {look.id === "notebook" ? <path d={`M${cell} 0H0V${cell}`} fill="none" stroke="#D2DFDF" strokeWidth="1" /> : <path d="M12 10.5v3M10.5 12h3" stroke="#2B4051" strokeWidth="1" />}
        </pattern>
      </defs>
      <rect width={w} height={h} fill={`url(#${id})`} />
    </svg>
  );
}
