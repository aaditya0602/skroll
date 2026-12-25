/** Drawing primitives. Every scene is built from these, so every theme can draw every scene. */
import { useMemo, type ReactNode } from "react";
import type { Look, Tone } from "../look.ts";
import { type Pt, type ShapeKind, clamp, ellipse, outline, partial, smooth, toPath, wobble } from "../geometry.ts";
import { type Face, type Fit, clip, fit, measure } from "../text.ts";

/** Where we are in a scene. `ms` is time since the beat began; Infinity means "show the settled state". */
export interface Frame { beat: number; p: number; ms: number }
export interface SceneProps<S> { scene: S; frame: Frame; look: Look; w: number; h: number; seed: string }

/** 0..1 for something that is on in some beats and off in others. */
export function presence(look: Look, frame: Frame, on: (beat: number) => boolean, order = 0): number {
  const now = on(frame.beat), before = frame.beat > 0 && on(frame.beat - 1);
  if (now === before) return now ? 1 : 0;
  const k = look.appear(frame.ms - order * look.stagger);
  return now ? k : clamp(1 - k);
}

interface TxtProps { x: number; y: number; t: Fit; face: Face; fill: string; anchor?: "start" | "middle" | "end"; opacity?: number; lh?: number }
/** Fitted lines, vertically centred on y. */
export function Txt({ x, y, t, face: own, fill, anchor = "middle", opacity = 1, lh = 1.18 }: TxtProps) {
  const face = t.face ?? own;
  if (opacity <= 0.01) return null;
  const top = y - ((t.lines.length - 1) * t.size * lh) / 2 + t.size * 0.35;
  return (
    <text textAnchor={anchor} fontFamily={face.family === "Fira Code" ? "Fira Code, monospace" : `${face.family}, sans-serif`} fontWeight={face.weight}
      fontSize={t.size} fill={fill} opacity={opacity} style={{ fontStretch: face.stretch ? "75%" : undefined, whiteSpace: "pre" }}>
      {t.lines.map((l, i) => <tspan key={i} x={x} y={top + i * t.size * lh}>{l}</tspan>)}
    </text>
  );
}

const radius = (look: Look) => (look.id === "notebook" ? 4 : look.id === "poster" ? 0 : 3);

interface ShapeProps { look: Look; kind?: ShapeKind; w: number; h: number; tone?: Tone; k?: number; hi?: number; seed: string; dashed?: boolean }
/** A shape centred on 0,0. k = how far it has been drawn, hi = how highlighted it is. */
export function Shape({ look, kind = "box", w, h, tone = "neutral", k = 1, hi = 0, seed, dashed }: ShapeProps) {
  const c = look.tones[tone];
  const hand = look.id === "notebook";
  const { d, d2, lid, area } = useMemo(() => {
    const pts = outline(kind, w, h, radius(look));
    const lidPts = kind === "cylinder" ? ellipse(w, Math.min(14, h / 3), 0.5, 0).map(([x, y]) => [x, y - h / 2 + Math.min(7, h / 6)] as Pt) : null;
    if (!hand) return { d: toPath(pts, true), d2: "", area: undefined, lid: lidPts && toPath(lidPts) };
    const closed = [...pts, pts[0]!];
    const sketch = (s: string, amp: number) => {
      if (kind !== "box" && kind !== "diamond") return smooth(wobble(closed, seed + s, amp, 13));
      // Four ruled strokes that overshoot their corners a touch, like a quick box on paper.
      const c = kind === "diamond" ? pts : outline("box", w, h, 0);
      const o = Math.min(2.2, w / 16);
      return c.map((p, i) => {
        const q = c[(i + 1) % 4]!, len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = ((q[0] - p[0]) / len) * o, uy = ((q[1] - p[1]) / len) * o;
        return smooth(wobble([[p[0] - ux, p[1] - uy], [q[0] + ux, q[1] + uy]], `${seed}${s}${i}`, amp, 24));
      }).join("");
    };
    return { d: sketch("1", 1.1), d2: sketch("2", 1.5), area: kind === "box" || kind === "diamond" ? toPath(kind === "diamond" ? pts : outline("box", w, h, 0), true) : undefined, lid: lidPts && smooth(lidPts) };
  }, [look, kind, w, h, seed, hand]);
  const shown = clamp(k);

  if (hand) {
    const pen = { fill: "none", stroke: c.edge, strokeLinecap: "round" as const, pathLength: 1, strokeDasharray: dashed ? undefined : "1 1", strokeDashoffset: 1 - shown };
    return (
      <g>
        <path d={area ?? d} fill={c.fill} opacity={shown} />
        {tone !== "neutral" && <path d={area ?? d} fill={`url(#hatch-${tone})`} opacity={shown} />}
        <path d={d} {...pen} strokeWidth={2} />
        <path d={d2} {...pen} strokeWidth={1} opacity={0.45} />
        {lid && <path d={lid} fill="none" stroke={c.edge} strokeWidth={1.6} opacity={shown} />}
      </g>
    );
  }
  if (look.id === "poster") {
    return (
      <g>
        <path d={d} fill={c.fill} />
        {hi > 0.01 && <path d={d} fill={c.hotFill} stroke={c.edge} strokeWidth={4} strokeLinejoin="round" opacity={clamp(hi)} />}
        {lid && <path d={lid} fill="none" stroke={hi > 0.5 ? c.edge : look.tones.neutral.text} strokeWidth={2.5} opacity={0.55} />}
      </g>
    );
  }
  return (
    <g>
      <path d={d} fill={c.fill} opacity={shown} />
      <path d={d} fill="none" stroke={c.edge} strokeWidth={1.5} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - shown} />
      {hi > 0.01 && <path d={d} fill={c.hotFill} stroke={c.edge} strokeWidth={1.5} opacity={clamp(hi)} />}
      {hi > 0.01 && <path d={toPath(outline("box", w + 9, h + 9, 0), true)} fill="none" stroke={c.edge} strokeWidth={1} opacity={clamp(hi) * 0.8} strokeDasharray={corners(w + 9, h + 9)} />}
      {lid && <path d={lid} fill="none" stroke={hi > 0.5 ? c.hotText : c.edge} strokeWidth={1.2} opacity={shown} />}
    </g>
  );
}
/** Dash pattern that leaves only the four corners of a w x h box. */
const corners = (w: number, h: number) => `7 ${w - 14} 14 ${h - 14} 14 ${w - 14} 14 ${h - 14} 7 0`;

/** Red pencil loop. Only the notebook circles things; the other looks recolour the shape itself. `square` fills the corners, for long runs. */
export function Loop({ look, w, h, k, seed, square = false }: { look: Look; w: number; h: number; k: number; seed: string; square?: boolean }) {
  const d = useMemo(() => {
    const push = (v: number, half: number) => (square ? Math.sign(v) * half * Math.sqrt(Math.abs(v) / half) : v);
    return smooth(wobble(ellipse(w, h, 1.12, -2.3).map(([x, y]): Pt => [push(x, w / 2), push(y, h / 2)]), seed, 1.6, 26));
  }, [w, h, seed, square]);
  if (look.id !== "notebook" || k <= 0.01) return null;
  return <path d={d} fill="none" stroke={look.mark} strokeWidth={2.4} strokeLinecap="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - clamp(k)} />;
}

export interface TileProps extends ShapeProps {
  x: number; y: number;
  label: string; sub?: string;
  max?: number;
  opacity?: number;
  face?: Face;
  /** Old label while a relabel is running, with its progress. */
  from?: string; swap?: number;
  loop?: boolean;
  /** Tight loop, for items packed side by side. */
  ring?: boolean;
}
/** A labelled shape: graph node, array item, stack frame, timeline span. */
export function Tile(props: TileProps) {
  const { look, x, y, w, h, kind = "box", tone = "neutral", k = 1, hi = 0, label, sub, max = 17, opacity = 1, face = look.label, from, swap = 1, loop = true, ring } = props;
  if (k <= 0.01 || opacity <= 0.01) return null;
  const c = look.tones[tone];
  const ink = hi > 0.5 && look.id !== "notebook" ? c.hotText : c.text;
  const shrink = kind === "diamond" ? 0.68 : kind === "circle" ? 0.8 : kind === "round" && w < h * 1.3 ? 0.84 : 1;
  let inner = { w: Math.max(20, w * shrink - (w < 44 ? 4 : 10)), h: Math.max(13, h * (kind === "diamond" ? 0.74 : kind === "circle" ? 0.8 : 1) - 4 - (kind === "cylinder" ? 10 : 0)) };
  const cy = kind === "cylinder" ? 4 : 0;
  // Long text in a round or pointed shape may use the full width; the corners it crosses are empty anyway.
  if (shrink < 1) { const t = fit(label, { w: inner.w, h: sub ? inner.h * 0.5 : inner.h, max, face }); if (t.broke || t.over) inner = { w: w - 2, h: h - 4 }; }
  // The label comes first. A sub-label that cannot fit under it is cut with an ellipsis rather than spilled.
  const labelH = (f: Fit) => f.lines.length * f.size * 1.18;
  const tightest = fit(label, { w: inner.w, h: inner.h * 0.5, max, face });
  const subFit = sub ? clip(fit(sub, { w: inner.w, h: Math.max(13, inner.h * 0.52), max: Math.max(11, max - 3), face: look.body }), inner.h - labelH(tightest)) : null;
  const subH = subFit ? labelH(subFit) : 0;
  const text = swap < 0.5 && from !== undefined ? from : label;
  const main = fit(text, { w: inner.w, h: inner.h - subH, max, face });
  const mainH = main.lines.length * main.size * 1.18;
  const scale = look.id === "poster" ? Math.max(0.01, k) * (1 + 0.05 * hi) : look.id === "nightboard" ? 0.96 + 0.04 * k : 1;
  const textOn = clamp(k * 2 - 1) * (from !== undefined ? Math.abs(swap - 0.5) * 2 : 1);
  return (
    <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(3)})`} opacity={opacity}>
      <Shape {...props} />
      <Txt x={0} y={cy - subH / 2} t={main} face={face} fill={ink} opacity={textOn} />
      {subFit && <Txt x={0} y={cy + mainH / 2} t={subFit} face={look.body} fill={ink} opacity={textOn} />}
      {(loop || ring) && <Loop look={look} w={ring ? w + 11 : w * 1.1 + 12} h={ring ? h + 11 : h * 1.16 + 12} k={hi} seed={props.seed} />}
    </g>
  );
}

interface WireProps { look: Look; pts: Pt[]; k?: number; color?: string; width?: number; dashed?: boolean; head?: boolean; seed: string; opacity?: number }
/** A line that draws itself, with an optional arrowhead riding the tip. */
export function Wire({ look, pts, k = 1, color = look.id === "poster" ? look.ink : look.tones.neutral.edge, width = look.stroke, dashed, head = true, seed, opacity = 1 }: WireProps) {
  const path = useMemo(() => (look.id === "notebook" ? wobble(pts, seed, 1.3, 20) : pts), [look, pts, seed]);
  if (k <= 0.01 || opacity <= 0.01) return null;
  const { pts: drawn, tip, angle } = partial(path, k);
  const size = look.id === "poster" ? 7.5 : look.id === "notebook" ? 8 : 6;
  const wing = (a: number, s = size): Pt => [tip[0] - Math.cos(angle + a) * s * 1.5, tip[1] - Math.sin(angle + a) * s * 1.5];
  // A solid head covers the tip, so stop the thick line a little early.
  const stem = head && look.id !== "notebook" ? [...drawn.slice(0, -1), [tip[0] - Math.cos(angle) * size, tip[1] - Math.sin(angle) * size] as Pt] : drawn;
  return (
    <g opacity={opacity} stroke={color} strokeWidth={width} fill="none" strokeLinecap={look.id === "poster" ? "butt" : "round"} strokeLinejoin="round">
      <path d={look.id === "notebook" ? smooth(stem) : toPath(stem)} strokeDasharray={dashed ? (look.id === "poster" ? "8 6" : "5 5") : undefined} />
      {head && (look.id === "notebook"
        ? <path d={toPath([wing(0.5), tip, wing(-0.42)])} />
        : <path d={toPath([wing(0.46), tip, wing(-0.46)], true)} fill={color} stroke="none" />)}
    </g>
  );
}

/** Shared SVG definitions: crayon hatching for the notebook. */
export function Defs({ look }: { look: Look }) {
  if (look.id !== "notebook") return null;
  return (
    <defs>
      {(["a", "b", "c"] as const).map((t) => (
        <pattern key={t} id={`hatch-${t}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
          <path d="M0 2.2H7" stroke={look.tones[t].edge} strokeWidth="1.1" opacity="0.2" />
        </pattern>
      ))}
    </defs>
  );
}

export function Canvas({ look, w, h, alt, children }: { look: Look; w: number; h: number; alt: string; children: ReactNode }) {
  return (
    <svg className="scene-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={alt}>
      <Defs look={look} />
      {children}
    </svg>
  );
}

/** Live values ("sem = 0"). Returns nodes plus the height they need. */
export function chipRows(look: Look, names: string[], longest: (n: string) => string, w: number) {
  const face = look.mono, size = 13;
  const widthOf = (n: string) => Math.ceil(fitW(n, look.label, 12) + fitW(longest(n), face, size) + 26);
  const rows: { name: string; x: number; y: number; w: number }[] = [];
  let x = 0, y = 0;
  for (const name of names) {
    const cw = Math.min(w, widthOf(name));
    if (x && x + cw > w) { x = 0; y += 32; }
    rows.push({ name, x, y, w: cw });
    x += cw + 8;
  }
  return { rows, h: names.length ? y + 28 : 0 };
}
const fitW = (s: string, face: Face, size: number) => measure(s, size, face);

export function Chips({ look, rows, frame, valueAt, seed, y = 0 }: { look: Look; rows: ReturnType<typeof chipRows>["rows"]; frame: Frame; valueAt: (name: string, beat: number) => string | undefined; seed: string; y?: number }) {
  return (
    <g transform={`translate(0 ${y})`}>
      {rows.map((r) => {
        const value = valueAt(r.name, frame.beat), before = frame.beat > 0 ? valueAt(r.name, frame.beat - 1) : undefined;
        if (value === undefined) return null;
        const changed = value !== before;
        const k = changed ? look.appear(frame.ms - 250) : 1;
        const flash = changed ? clamp(1.6 - (frame.ms - 250) / 900) * clamp(k) : 0;
        const nameW = fitW(r.name, look.label, 12);
        const shown = k < 0.5 && before !== undefined ? before : value;
        const paper = look.id === "poster" ? look.tones.neutral.text : look.panel;
        return (
          <g key={r.name} transform={`translate(${r.x} ${r.y})`} opacity={before === undefined ? clamp(k) : 1}>
            <rect width={r.w} height={26} rx={look.id === "poster" ? 0 : 3} fill={paper} stroke={look.id === "poster" ? "none" : look.rule} />
            {flash > 0.01 && <rect width={r.w} height={26} rx={look.id === "poster" ? 0 : 3} fill={look.id === "poster" ? look.mark : "none"} stroke={look.mark} strokeWidth={2} opacity={flash} />}
            <Txt x={8} y={13} anchor="start" t={{ size: 12, lines: [r.name] }} face={look.label} fill={look.id === "poster" ? (flash > 0.5 ? look.markText : look.muted) : look.muted} />
            <Txt x={16 + nameW} y={13} anchor="start" t={{ size: 13, lines: [shown] }} face={look.mono} fill={look.id === "poster" && flash > 0.5 ? look.markText : look.ink} opacity={before !== undefined && changed ? Math.abs(k - 0.5) * 2 : 1} />
          </g>
        );
      })}
    </g>
  );
}
