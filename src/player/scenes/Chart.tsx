import { useMemo } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { type Pt, type Rect, clamp, lerp, line, noise, overlap, partial, smooth, toPath, wobble } from "../geometry.ts";
import type { Look } from "../look.ts";
import { fit, measure } from "../text.ts";
import { type SceneProps, Txt, Wire, presence } from "./kit.tsx";

type Chart = SceneOf<"chart">;

export function layoutChart(scene: Chart, w: number, h: number, look: Look) {
  const face = look.body;
  const left = Math.min(74, Math.max(10, ...scene.y.ticks.map((t) => measure(t.label, 12, look.mono) + 10)));
  const legend: { id: string; x: number; y: number }[] = [];
  let lx = 0, ly = 0;
  for (const s of scene.series) {
    const sw = measure(s.label, 13, look.label) + 30;
    if (lx && lx + sw > w) { lx = 0; ly += 22; }
    legend.push({ id: s.id, x: lx, y: ly });
    lx += sw + 10;
  }
  const top = ly + 22 + 24; // legend, then the y-axis label
  const plotW = w - left - 10;
  const step = Math.min(...scene.x.ticks.slice(1).map((t, i) => ((t.at - scene.x.ticks[i]!.at) / (scene.x.max - scene.x.min || 1)) * plotW), plotW);
  const X = (v: number) => left + ((v - scene.x.min) / (scene.x.max - scene.x.min || 1)) * plotW;
  // Neighbouring x labels that would touch go on alternate rows.
  const crowded = scene.x.ticks.some((t, i) => i > 0 && X(t.at) - X(scene.x.ticks[i - 1]!.at) < (measure(t.label, 12, look.mono) + measure(scene.x.ticks[i - 1]!.label, 12, look.mono)) / 2 + 5);
  const bottom = (scene.x.ticks.length ? 20 : 4) + (crowded ? 15 : 0) + 20;
  const plotH = Math.min(h - top - bottom, plotW * 1.15);
  const y0 = top + Math.max(0, (h - top - bottom - plotH) * 0.4);
  const Y = (v: number) => y0 + plotH - ((v - scene.y.min) / (scene.y.max - scene.y.min || 1)) * plotH;
  return { left, legend, step, plot: { x: left, y: y0, w: plotW, h: plotH } as Rect, X, Y, crowded, face, legendTop: y0 - top };
}

export function ChartScene({ scene, frame, look, w, h, seed }: SceneProps<Chart>) {
  const g = useMemo(() => layoutChart(scene, w, h, look), [scene, w, h, look]);
  const beat = scene.beats[frame.beat]!, before = scene.beats[frame.beat - 1];
  const mentioned = new Set(scene.beats.flatMap((b) => b.show));
  const on = (id: string) => (b: number) => !mentioned.has(id) || scene.beats.slice(0, b + 1).some((x) => x.show.includes(id));
  const poster = look.id === "poster", hand = look.id === "notebook";
  const intro = frame.beat ? 1 : look.appear(frame.ms);
  const { plot, X, Y } = g;
  const right = plot.x + plot.w, bottom = plot.y + plot.h;
  const axis = hand || poster ? look.ink : look.muted;
  const zero = clamp(Y(clamp(0, scene.y.min, scene.y.max)), plot.y, bottom);

  const fade = (id: string) => {
    const quiet = (b: typeof beat | undefined) => Number(!!b && b.highlight.length > 0 && !b.highlight.includes(id));
    return 1 - 0.5 * lerp(quiet(before), quiet(beat), clamp(look.move(frame.ms)));
  };
  const draw = (id: string, order: number) => {
    if (!on(id)(frame.beat)) return 0;
    if (frame.beat && on(id)(frame.beat - 1)) return 1;
    return frame.ms === Infinity ? 1 : clamp((frame.ms - 350 - order * 200) / 1300);
  };
  const barW = useMemo(() => {
    const xs = [...new Set(scene.series.flatMap((s) => s.points.map((p) => X(p[0]))))].sort((a, b) => a - b);
    const gap = Math.min(...xs.slice(1).map((x, i) => x - xs[i]!), plot.w / Math.max(2, xs.length));
    return Math.max(4, Math.min(56, gap * 0.76) / scene.series.length);
  }, [scene, X, plot.w]);
  const color = (tone: keyof Look["tones"]) => (poster ? look.tones[tone].fill : look.tones[tone].edge);

  const marker = beat.marker ?? undefined, old = before?.marker;
  const mk = marker ? (old ? look.move(frame.ms) : look.appear(frame.ms - 700)) : 0;

  return (
    <g>
      {poster && <rect x={plot.x} y={plot.y - 6} width={plot.w + 10} height={plot.h + 6} fill={look.deep} />}
      <g transform={`translate(0 ${g.legendTop})`}>
        {scene.series.map((s) => {
          const at = g.legend.find((l) => l.id === s.id)!;
          const o = clamp(presence(look, frame, on(s.id)));
          return (
            <g key={s.id} transform={`translate(${at.x} ${at.y})`} opacity={o}>
              {scene.chart === "line" ? <path d="M0 11H18" stroke={color(s.tone)} strokeWidth={poster ? 6 : 3} strokeDasharray={dashFor(scene, s.id)} /> : <rect x={2} y={4} width={13} height={13} fill={color(s.tone)} rx={scene.chart === "scatter" ? 7 : 0} />}
              <Txt x={24} y={11} anchor="start" t={{ size: 13, lines: [s.label] }} face={look.label} fill={look.ink} />
            </g>
          );
        })}
      </g>
      <Txt x={0} y={plot.y - 16} anchor="start" t={fit(scene.y.label, { w: w * 0.8, max: 12, face: look.body, lines: 1 })} face={look.body} fill={look.muted} opacity={clamp(intro)} />
      <g opacity={clamp(intro)}>
        {scene.y.ticks.map((t, i) => (
          <g key={i}>
            <path d={`M${plot.x} ${Y(t.at)}H${right}`} stroke={look.rule} strokeWidth={1} opacity={poster ? 0.3 : 0.75} strokeDasharray={look.id === "nightboard" ? "2 5" : undefined} />
            <Txt x={plot.x - 6} y={Y(t.at)} anchor="end" t={fit(t.label, { w: plot.x - 4, max: 12, face: look.mono })} face={look.mono} fill={look.muted} />
          </g>
        ))}
        {scene.x.ticks.map((t, i) => {
          const tick = fit(t.label, { w: g.step * (g.crowded ? 2 : 1) - 4, max: 12, face: look.mono, lines: 1 });
          const lw = measure(tick.lines[0]!, tick.size, tick.face ?? look.mono) / 2;
          return (
            <g key={i}>
              <path d={`M${X(t.at)} ${bottom}v5`} stroke={axis} strokeWidth={1.2} />
              <Txt x={clamp(X(t.at), lw, w - lw)} y={bottom + 14 + (g.crowded && i % 2 ? 15 : 0)} t={tick} face={look.mono} fill={look.muted} />
            </g>
          );
        })}
        <Txt x={right} y={bottom + (scene.x.ticks.length ? 32 : 14) + (g.crowded ? 15 : 0)} anchor="end" t={fit(scene.x.label, { w: plot.w, max: 12, face: look.body, lines: 1 })} face={look.body} fill={look.muted} />
      </g>
      <Wire look={look} pts={line(plot.x, plot.y - 6, plot.x, bottom)} k={intro} head={false} color={axis} width={poster ? 3 : hand ? 2 : 1.2} seed={seed + "y"} />
      <Wire look={look} pts={line(plot.x, bottom, right + 6, bottom)} k={intro} head={false} color={axis} width={poster ? 3 : hand ? 2 : 1.2} seed={seed + "x"} />

      {scene.series.map((s, si) => {
        const k = draw(s.id, Math.max(0, beat.show.indexOf(s.id)));
        if (k <= 0) return null;
        const strong = beat.highlight.includes(s.id);
        const pts = s.points.map(([x, y]) => [X(x), Y(y)] as Pt);
        const eased = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        return (
          <g key={s.id} opacity={fade(s.id)}>
            {scene.chart === "line" && <Series look={look} pts={pts} k={eased} color={color(s.tone)} width={(poster ? 6 : hand ? 3 : 2.4) + (strong ? 1.5 : 0)} dash={dashFor(scene, s.id)} seed={seed + s.id} />}
            {scene.chart === "scatter" && pts.map(([x, y], i) => { const o = clamp(look.appear((k * 1300 * pts.length - i * 1300 * 0.6) / Math.max(1, pts.length) * 2)); return <circle key={i} cx={x} cy={y} r={(poster ? 7 : 4.5) * o} fill={color(s.tone)} stroke={look.bg} strokeWidth={1} />; })}
            {scene.chart === "bar" && pts.map(([x, y], i) => {
              const grow = clamp(look.appear((k * 1300 - (i / pts.length) * 700) * 0.9)), bx = x - (barW * scene.series.length) / 2 + si * barW;
              const bh = Math.abs(zero - y) * grow, by = y < zero ? zero - bh : zero;
              return (
                <g key={i}>
                  <rect x={bx + 1} y={by} width={barW - 2} height={bh} fill={poster ? color(s.tone) : look.tones[s.tone].fill} stroke={poster ? "none" : color(s.tone)} strokeWidth={hand ? 2 : 1.5} />
                  {hand && <rect x={bx + 1} y={by} width={barW - 2} height={bh} fill={s.tone === "neutral" ? "none" : `url(#hatch-${s.tone})`} />}
                </g>
              );
            })}
          </g>
        );
      })}
      {marker && mk > 0.02 && <Marker look={look} plot={plot} w={w} k={mk} x={X(old ? lerp(old.x, marker.x, mk) : marker.x)} y={Y(old ? lerp(old.y, marker.y, mk) : marker.y)} label={marker.label} moving={!!old} lines={scene.series.filter((s) => on(s.id)(frame.beat)).map((s) => s.points.map(([x, y]) => [X(x), Y(y)] as Pt))} />}
    </g>
  );
}

/** Lines differ by dash as well as colour. */
const dashFor = (scene: Chart, id: string) => [undefined, "9 6", "3 5", "14 5 3 5"][scene.series.findIndex((s) => s.id === id) % 4];

function Series({ look, pts, k, color, width, dash, seed }: { look: Look; pts: Pt[]; k: number; color: string; width: number; dash?: string; seed: string }) {
  const path = useMemo(() => (look.id === "notebook" && pts.length > 1 ? wobble(pts, seed, 0.8, 9) : pts), [look, pts, seed]);
  if (pts.length === 1) return <circle cx={pts[0]![0]} cy={pts[0]![1]} r={width + 2} fill={color} />;
  const { pts: drawn, tip } = partial(path, k);
  return (
    <g>
      <path d={look.id === "notebook" ? smooth(drawn) : toPath(drawn)} fill="none" stroke={color} strokeWidth={width} strokeDasharray={dash} strokeLinejoin="round" strokeLinecap={dash ? "butt" : "round"} />
      {k < 1 && <circle cx={tip[0]} cy={tip[1]} r={width + 1.5} fill={color} />}
    </g>
  );
}

function Marker({ look, plot, w, x, y, k, label, moving, lines }: { look: Look; plot: Rect; w: number; x: number; y: number; k: number; label: string; moving: boolean; lines: Pt[][] }) {
  const t = fit(label, { w: 120, max: 13, face: look.label, lines: 2 });
  const bw = Math.max(...t.lines.map((l) => measure(l, t.size, t.face ?? look.label))) + 14, bh = t.lines.length * t.size * 1.18 + 8;
  // Try spots around the point and keep the one that hides least of the drawing.
  let best = { x: 0, y: 0, score: Infinity };
  for (const [dx, dy] of [[0, -1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [1, 1], [-1, 1]] as const) {
    const cx = clamp(x + dx * (bw / 2 + 14), plot.x + bw / 2, w - bw / 2), cy = clamp(y + dy * (bh / 2 + 14), plot.y + bh / 2 - 6, plot.y + plot.h - bh / 2 - 3);
    const box = { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
    let score = overlap(box, { x: x - 9, y: y - 9, w: 18, h: 18 }) + Math.abs(dx) + (dy > 0 ? 1 : 0);
    for (const l of lines) for (let i = 0; i <= 40; i++) { const p = partial(l, i / 40).tip; if (p[0] > box.x && p[0] < box.x + bw && p[1] > box.y && p[1] < box.y + bh) score += 12; }
    if (score < best.score) best = { x: cx, y: cy, score };
  }
  const o = moving ? 1 : clamp(k), r = look.id === "poster" ? 9 : 6;
  const wob = noise(label)() * 2;
  return (
    <g opacity={o}>
      <circle cx={x} cy={y} r={r * (moving ? 1 : k)} fill={look.mark} stroke={look.id === "poster" ? look.markText : look.bg} strokeWidth={2.5} />
      <g transform={`translate(${best.x} ${best.y}) rotate(${look.id === "notebook" ? wob : 0})`}>
        <rect x={-bw / 2} y={-bh / 2} width={bw} height={bh} fill={look.mark} rx={look.id === "poster" ? 0 : look.id === "notebook" ? 7 : 2} />
        <Txt x={0} y={0} t={t} face={look.label} fill={look.markText} />
      </g>
    </g>
  );
}
