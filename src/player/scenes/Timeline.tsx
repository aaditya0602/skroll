import { useMemo } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { clamp, lerp, line, overlap, uniq } from "../geometry.ts";
import type { Look } from "../look.ts";
import { fit, measure } from "../text.ts";
import { type SceneProps, Tile, Txt, Wire, presence } from "./kit.tsx";

type TimelineS = SceneOf<"timeline">;
const HEAD = 34, AXIS = 6;

/**
 * Time runs down the phone. Positions are abstract, so the scale may stretch: every span gets at
 * least the height its label needs, and order is always kept.
 */
export function layoutTimeline(scene: TimelineS, w: number, h: number, look: Look) {
  const lane = (w - AXIS) / scene.tracks.length;
  const sw = Math.min(lane - 14, 170);
  const labels = Object.fromEntries(scene.spans.map((s) => [s.id, fit(s.label, { w: sw - 10, max: 14, face: look.label, lines: 3 })]));
  const marks = uniq([0, 100, ...scene.spans.flatMap((s) => [s.start, s.end]), ...scene.arrows.map((a) => a.at)]).sort((a, b) => a - b);
  const room = h - HEAD - 10;
  const gaps = marks.slice(1).map((m, i) => ((m - marks[i]!) / 100) * room);
  const need = [
    ...scene.spans.map((s) => ({ from: marks.indexOf(s.start), to: marks.indexOf(s.end), px: labels[s.id]!.lines.length * labels[s.id]!.size * 1.18 + 7 })),
    // Labelled arrows need air above the previous mark.
    ...scene.arrows.filter((a) => a.label).map((a) => ({ from: Math.max(0, marks.indexOf(a.at) - 1), to: marks.indexOf(a.at), px: 17 })),
  ];
  for (let pass = 0; pass < 12; pass++) {
    const floor = gaps.map(() => 0);
    for (const n of need) {
      const have = gaps.slice(n.from, n.to).reduce((a, b) => a + b, 0);
      if (n.to <= n.from) continue;
      const grow = Math.max(1, n.px / Math.max(have, 0.01));
      for (let i = n.from; i < n.to; i++) floor[i] = Math.max(floor[i]!, have < n.px ? (have > 0 ? gaps[i]! * grow : n.px / (n.to - n.from)) : 0);
    }
    gaps.forEach((g, i) => (gaps[i] = Math.max(g, floor[i]!)));
    const total = gaps.reduce((a, b) => a + b, 0);
    if (total <= room + 0.5) break;
    // Take the excess from gaps that no span depends on this pass.
    const slack = gaps.map((g, i) => (floor[i] ? 0 : g)), loose = slack.reduce((a, b) => a + b, 0);
    if (loose > total - room) gaps.forEach((g, i) => (gaps[i] = g - (slack[i]! / loose) * (total - room)));
    else gaps.forEach((g, i) => (gaps[i] = g * (room / total)));
  }
  const ys = marks.map((_, i) => HEAD + gaps.slice(0, i).reduce((a, b) => a + b, 0));
  const y = (t: number) => {
    const i = Math.max(0, marks.findIndex((m) => m >= t));
    if (marks[i] === t || i === 0) return ys[i]!;
    return lerp(ys[i - 1]!, ys[i]!, (t - marks[i - 1]!) / (marks[i]! - marks[i - 1]!));
  };
  return { lane, sw, labels, y, x: (track: string) => AXIS + lane * (scene.tracks.findIndex((t) => t.id === track) + 0.5), end: ys.at(-1)! };
}

export function TimelineScene({ scene, frame, look, w, h, seed }: SceneProps<TimelineS>) {
  const g = useMemo(() => layoutTimeline(scene, w, h, look), [scene, w, h, look]);
  const from = scene.beats[frame.beat - 1]?.until ?? 0, to = scene.beats[frame.beat]!.until;
  // The playhead sweeps for most of the beat, then rests.
  const k = frame.ms === Infinity ? 1 : clamp(frame.p / 0.72);
  const now = lerp(g.y(from), g.y(to), k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
  const poster = look.id === "poster";
  const intro = frame.beat ? 1 : look.appear(frame.ms);

  return (
    <g>
      {scene.tracks.map((t) => {
        const x = g.x(t.id);
        return (
          <g key={t.id} opacity={clamp(intro)}>
            {poster && <rect x={x - g.lane / 2 + 3} y={HEAD - 4} width={g.lane - 6} height={h - HEAD + 4} fill={look.deep} />}
            <Txt x={x} y={HEAD / 2 - 3} t={fit(t.label, { w: g.lane - 8, h: HEAD - 4, max: 16, face: look.label })} face={look.label} fill={look.ink} />
            {!poster && <Wire look={look} pts={line(x, HEAD - 3, x, h - 2)} k={intro} head={false} color={look.rule} width={look.id === "notebook" ? 1.6 : 1} seed={seed + t.id} dashed={look.id === "nightboard"} />}
          </g>
        );
      })}
      {scene.spans.map((s) => {
        const y0 = g.y(s.start), y1 = g.y(s.end);
        const shown = clamp((now - y0) / Math.max(1, Math.min(y1 - y0, 26)));
        if (shown <= 0 || (now <= y0 && s.start > 0)) return null;
        const full = Math.max(15, y1 - y0 - 3), len = Math.max(Math.min(15, full), Math.min(full, now - y0));
        const hi = presence(look, frame, (b) => scene.beats[b]!.highlight.includes(s.id));
        return (
          <g key={s.id}>
            <Tile look={look} tone={s.tone} x={g.x(s.track)} y={y0 + 1.5 + len / 2} w={g.sw} h={Math.round(len)} label={len >= Math.min(full, g.labels[s.id]!.lines.length * g.labels[s.id]!.size * 1.18 + 6) ? s.label : ""} max={14} k={poster ? 1 : Math.max(0.55, shown)} hi={hi} seed={seed + s.id} loop={len >= full - 1} />
          </g>
        );
      })}
      {scene.arrows.map((a) => {
        const y = g.y(a.at), x0 = g.x(a.fromTrack), x1 = g.x(a.toTrack);
        if (now < y - 0.5 || x0 === x1) return null;
        const inSpan = (track: string) => scene.spans.some((s) => s.track === track && s.start < a.at && s.end > a.at);
        const dir = Math.sign(x1 - x0), edge = (track: string) => (inSpan(track) ? g.sw / 2 + 2 : 3);
        const t = frame.ms === Infinity || g.y(from) > y ? 1 : clamp((now - y) / 14 + (k >= 1 ? 1 : 0));
        const label = a.label && fit(a.label, { w: Math.abs(x1 - x0) - 8, max: 12, face: look.body, lines: 2 });
        const lw = label ? Math.max(...label.lines.map((l) => measure(l, label.size, label.face ?? look.body))) + 8 : 0, lh = label ? label.lines.length * label.size * 1.18 + 2 : 0;
        // Slide the label along the arrow, above or below it, until it hides no span label.
        let at = { x: (x0 + x1) / 2, y: y - lh / 2 - 4, score: Infinity };
        if (label) for (const k2 of [0.5, 0.25, 0.75, 0.12, 0.88]) for (const side of [-1, 1]) {
          const x = clamp(lerp(x0, x1, k2), lw / 2, w - lw / 2), cy = y + side * (lh / 2 + 4);
          let score = Math.abs(k2 - 0.5) + (side > 0 ? 0.2 : 0);
          for (const s of scene.spans) {
            const t2 = g.labels[s.id]!, tw = Math.max(...t2.lines.map((l) => measure(l, t2.size, t2.face ?? look.label))), th = t2.lines.length * t2.size * 1.2;
            score += overlap({ x: x - lw / 2, y: cy - lh / 2, w: lw, h: lh }, { x: g.x(s.track) - tw / 2, y: (g.y(s.start) + g.y(s.end) - th) / 2, w: tw, h: th });
          }
          if (score < at.score) at = { x, y: cy, score };
        }
        return (
          <g key={a.id}>
            <Wire look={look} pts={line(x0 + dir * edge(a.fromTrack), y, x1 - dir * edge(a.toTrack), y)} k={t} color={look.mark} seed={seed + a.id} />
            {label && t > 0.6 && <g><rect x={at.x - lw / 2} y={at.y - lh / 2} width={lw} height={lh} fill={poster ? look.markText : look.bg} rx={2} /><Txt x={at.x} y={at.y} t={label} face={look.body} fill={look.id === "notebook" ? look.mark : poster ? look.mark : look.ink} /></g>}
          </g>
        );
      })}
      <g opacity={clamp(intro)}>
        <path d={`M0 ${now}H${w}`} stroke={look.mark} strokeWidth={poster ? 3 : 1.5} opacity={0.9} />
        <path d={poster ? `M-4 ${now - 8}l12 8l-12 8z` : `M-2 ${now - 5}l8 5l-8 5z`} fill={look.mark} />
      </g>
    </g>
  );
}
