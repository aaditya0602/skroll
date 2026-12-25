/** Hook and recap: the scenes where the words are the picture. */
import { useMemo } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { clamp, line, smooth, wobble } from "../geometry.ts";
import type { Look } from "../look.ts";
import { fit, measure } from "../text.ts";
import { type SceneProps, Txt, Wire } from "./kit.tsx";

export function HookScene({ scene, frame, look, w, h, seed }: SceneProps<SceneOf<"hook">>) {
  const poster = look.id === "poster", hand = look.id === "notebook";
  const max = poster ? 84 : hand ? 52 : 40, lh = poster ? 0.94 : hand ? 1.12 : 1.28;
  const head = useMemo(() => fit(scene.headline, { w: w - 6, h: h * 0.62, max, min: 20, face: look.display, lh, lines: 7 }), [scene, w, h, max, look, lh]);
  const sub = useMemo(() => (scene.sub ? fit(scene.sub, { w: w * (poster ? 0.94 : 0.9), max: poster ? 21 : 19, min: 14, face: look.body, lines: 5, lh: 1.34 }) : null), [scene, w, look, poster]);
  const headH = head.lines.length * head.size * lh, subH = sub ? sub.lines.length * sub.size * 1.34 + 30 : 0;
  const top = Math.max(0, (h - headH - subH) * (poster ? 0.36 : 0.42));
  const ms = frame.beat ? Infinity : frame.ms;
  const lastW = measure(head.lines.at(-1)!, head.size, look.display);
  const under = useMemo(() => {
    const y = top + headH + (hand ? 1 : 10);
    return hand ? [wobble(line(2, y, Math.max(lastW, 90), y - 4), seed, 2.4, 30), wobble(line(Math.max(lastW, 90) * 0.96, y + 6, 26, y + 5), seed + "b", 1.8, 34)] : [line(0, y, w, y)];
  }, [hand, top, headH, lastW, seed, w]);
  const rule = clamp(look.move(ms - 700 - head.lines.length * 120));

  return (
    <g>
      {head.lines.map((l, i) => {
        const k = look.appear(ms - 120 - i * look.stagger * 1.4);
        const y = top + (i + 0.5) * head.size * lh;
        return (
          <g key={i} transform={poster ? `translate(${(1 - k) * -w * 0.5} 0)` : hand ? undefined : `translate(0 ${(1 - k) * 12})`} opacity={clamp(k * 1.4)}>
            {hand
              ? <><clipPath id={`${seed}w${i}`}><rect x={-6} y={y - head.size} width={(w + 12) * clamp(k)} height={head.size * 2} /></clipPath><g clipPath={`url(#${seed}w${i})`}><Txt x={0} y={y} anchor="start" t={{ size: head.size, lines: [l] }} face={look.display} fill={look.ink} /></g></>
              : <Txt x={0} y={y} anchor="start" t={{ size: head.size, lines: [l] }} face={look.display} fill={look.ink} />}
          </g>
        );
      })}
      {hand && under.map((p, i) => <path key={i} d={smooth(p)} fill="none" stroke={look.mark} strokeWidth={3 - i} strokeLinecap="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - clamp(rule * 2 - i)} />)}
      {look.id === "nightboard" && <>
        <Wire look={look} pts={under[0]!} k={rule} head={false} color={look.mark} seed="r" />
        {/* Drafting corners that close in on the headline. */}
        {([[0, 1, 1], [w, 1, -1], [0, -1, 1], [w, -1, -1]] as const).map(([x, up, side], i) => {
          const y = up > 0 ? top - 26 - 14 * (1 - rule) : top + headH + subH + 26 + 14 * (1 - rule);
          return <path key={i} d={`M${x} ${y + up * 22}V${y}H${x + side * 22}`} fill="none" stroke={look.tones.a.edge} strokeWidth={1.5} opacity={clamp(look.appear(ms))} />;
        })}
      </>}
      {sub && (
        <g opacity={rule} transform={`translate(0 ${(1 - rule) * 10})`}>
          {poster && <rect x={-20} y={top + headH + 16} width={6 + 14} height={subH - 20} fill={look.mark} />}
          <Txt x={poster ? 12 : 0} y={top + headH + 30 + (subH - 30) / 2} anchor="start" lh={1.34} t={sub} face={look.body} fill={hand ? look.muted : look.ink} />
        </g>
      )}
    </g>
  );
}

export function layoutRecap(points: string[], w: number, h: number, look: Look) {
  const poster = look.id === "poster", face = poster ? look.display : look.id === "notebook" ? look.label : look.body;
  const lh = poster ? 1.02 : 1.26, indent = poster ? 14 : 40, pad = poster ? 24 : 26;
  const at = (max: number) => points.map((p) => fit(p, { w: w - indent - 8, max, face, lh, balance: true }));
  const total = (f: ReturnType<typeof at>) => f.reduce((s, t) => s + t.lines.length * t.size * lh + pad, 0);
  let max = poster ? 46 : look.id === "notebook" ? 34 : 25, fits = at(max);
  while (max > 12 && total(fits) > h) fits = at((max -= 0.5));
  const size = Math.min(...fits.map((f) => f.size));
  fits = at(size);
  const heights = fits.map((t) => t.lines.length * t.size * lh + pad);
  const gap = Math.min(30, Math.max(0, h - total(fits)) / (points.length + 1));
  const top = Math.max(0, (h - total(fits) - gap * (points.length - 1)) * 0.4);
  return { fits, heights, face, lh, indent, ys: heights.map((_, i) => top + heights.slice(0, i).reduce((a, b) => a + b + gap, 0)) };
}

export function RecapScene({ scene, frame, look, w, h, seed }: SceneProps<SceneOf<"recap">>) {
  const g = useMemo(() => layoutRecap(scene.points, w, h, look), [scene, w, h, look]);
  const now = scene.beats[frame.beat]!.pointsShown, was = scene.beats[frame.beat - 1]?.pointsShown ?? 0;
  const tones = ["a", "b", "c", "neutral"] as const;
  return (
    <g>
      {scene.points.map((_, i) => {
        if (i >= now) return null;
        const ms = i < was ? Infinity : frame.ms - (i - was) * 420;
        const k = look.appear(ms), y = g.ys[i]!, rh = g.heights[i]!, tone = look.tones[tones[i]!];
        if (k <= 0) return null;
        if (look.id === "poster") {
          return (
            <g key={i} transform={`translate(${(1 - k) * w * (i % 2 ? 1 : -1)} 0)`}>
              <rect x={-4} y={y} width={w + 8} height={rh - 3} fill={tone.fill} />
              <Txt x={12} y={y + rh / 2 - 1} anchor="start" lh={g.lh} t={g.fits[i]!} face={g.face} fill={tone.text} />
            </g>
          );
        }
        const cy = y + rh / 2, tick = clamp(look.appear(ms - 380));
        return (
          <g key={i}>
            {look.id === "notebook"
              ? <><g transform={`translate(15 ${cy})`}><path d={smooth(wobble([[-9, -9], [9, -9], [9, 9], [-9, 9], [-9, -9]], seed + i, 1, 9))} fill={look.panel} stroke={look.ink} strokeWidth={2} opacity={clamp(k)} /><path d="M-6 0L-1 7L12 -13" fill="none" stroke={look.mark} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - tick} /></g></>
              : <><path d={`M12 ${y + 6}V${y + rh - 6}`} stroke={tone.edge} strokeWidth={2} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - clamp(k)} /><circle cx={12} cy={cy} r={5 * tick} fill={look.bg} stroke={tone.edge} strokeWidth={2} /></>}
            <Txt x={g.indent} y={cy} anchor="start" lh={g.lh} t={g.fits[i]!} face={g.face} fill={look.ink} opacity={clamp(k)} />
          </g>
        );
      })}
    </g>
  );
}
