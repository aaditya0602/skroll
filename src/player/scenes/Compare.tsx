import { useMemo } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { clamp, line } from "../geometry.ts";
import type { Look } from "../look.ts";
import { type Fit, NARROW, fit, measure } from "../text.ts";
import { type SceneProps, Shape, Txt, Wire } from "./kit.tsx";

type Compare = SceneOf<"compare">;
const HEAD = 40;

export function layoutCompare(scene: Compare, w: number, h: number, look: Look) {
  const col = (w - 10) / 2;
  let face = look.body;
  const size = (max: number) => scene.rows.map((r) => [r.left, r.right].map((t) => ({ ...fit(t, { w: col - 16, max, face, lh: 1.24 }), face })));
  const rowH = (cells: Fit[]) => 20 + Math.max(...cells.map((c) => c.lines.length * c.size * 1.24)) + 12;
  let max = 20, cells = size(max);
  while (max > 11 && HEAD + cells.reduce((s, c) => s + rowH(c), 0) > h) cells = size((max -= 0.5));
  if (HEAD + cells.reduce((s, c) => s + rowH(c), 0) > h) { face = NARROW; max = 14; cells = size(max); while (max > 11 && HEAD + cells.reduce((s, c) => s + rowH(c), 0) > h) cells = size((max -= 0.5)); }
  // One size for the whole table reads better than five.
  const used = Math.min(...cells.flat().map((c) => c.size));
  cells = size(used);
  const natural = cells.map(rowH), spare = Math.max(0, h - HEAD - natural.reduce((a, b) => a + b, 0));
  const heights = natural.map((x) => x + Math.min(56, (spare * 0.7) / scene.rows.length));
  const total = HEAD + heights.reduce((a, b) => a + b, 0);
  const top = Math.max(0, (h - total) * 0.4);
  return { col, cells, heights, top, total, ys: heights.map((_, i) => top + HEAD + heights.slice(0, i).reduce((a, b) => a + b, 0)) };
}

export function CompareScene({ scene, frame, look, w, h, seed }: SceneProps<Compare>) {
  const g = useMemo(() => layoutCompare(scene, w, h, look), [scene, w, h, look]);
  const now = scene.beats[frame.beat]!.rowsShown, was = scene.beats[frame.beat - 1]?.rowsShown ?? 0;
  const intro = frame.beat ? 1 : look.appear(frame.ms);
  const poster = look.id === "poster", hand = look.id === "notebook";
  const right = g.col + 10, bottom = g.top + g.total;
  const head = (label: string, x: number, tone: "a" | "b", order: number) => {
    const k = frame.beat ? 1 : look.appear(frame.ms - order * 160);
    return (
      <g transform={`translate(${x + g.col / 2} ${g.top + 17})`} opacity={clamp(k)}>
        <Shape look={look} tone={tone} w={g.col} h={34} k={k} seed={seed + tone} />
        <Txt x={0} y={0} t={fit(label, { w: g.col - 12, h: 32, max: 18, face: look.label })} face={look.label} fill={look.tones[tone].text} />
      </g>
    );
  };
  return (
    <g>
      {poster && <><rect x={0} y={g.top + 34} width={g.col} height={g.total - 34} fill={look.deep} /><rect x={right} y={g.top + 34} width={g.col} height={g.total - 34} fill={look.deep} /></>}
      {!poster && <Wire look={look} pts={line(w / 2, g.top + 4, w / 2, bottom)} k={intro} head={false} color={hand ? look.tones.neutral.edge : look.rule} width={hand ? 2 : 1} seed={seed + "mid"} />}
      {head(scene.left, 0, "a", 0)}
      {head(scene.right, right, "b", 1)}
      {scene.rows.map((r, i) => {
        if (i >= now) return null;
        const k = i < was ? 1 : look.appear(frame.ms - 250 - (i - was) * 260);
        const k2 = i < was ? 1 : look.appear(frame.ms - 430 - (i - was) * 260);
        const y = g.ys[i]!, body = y + 24 + (g.heights[i]! - 32) / 2;
        const slide = (x: number) => (look.id === "nightboard" ? 0 : (1 - x) * 14);
        const fresh = i >= was && i < now;
        return (
          <g key={i}>
            {(i > 0 || !poster) && <Wire look={look} pts={line(0, y, w, y)} k={k} head={false} color={look.rule} width={poster ? 2 : 1} seed={`${seed}r${i}`} opacity={poster ? 0.4 : 1} />}
            <AspectTag look={look} x={w / 2} y={y + 13} label={r.aspect} k={k} fresh={fresh} />
            <Txt x={g.col / 2 - slide(k)} y={body} t={g.cells[i]![0]!} lh={1.24} face={look.body} fill={look.ink} opacity={clamp(k)} />
            <Txt x={right + g.col / 2 + slide(k2)} y={body} t={g.cells[i]![1]!} lh={1.24} face={look.body} fill={look.ink} opacity={clamp(k2)} />
          </g>
        );
      })}
    </g>
  );
}

function AspectTag({ look, x, y, label, k, fresh }: { look: Look; x: number; y: number; label: string; k: number; fresh: boolean }) {
  const t = fit(label, { w: 200, max: 14, face: look.label, lines: 1 });
  const w = measure(t.lines[0]!, t.size, t.face ?? look.label) + 16;
  const poster = look.id === "poster";
  return (
    <g opacity={clamp(k)}>
      <rect x={x - w / 2} y={y - 10} width={w} height={20} fill={poster ? look.markText : look.bg} rx={poster ? 0 : 4} />
      <Txt x={x} y={y} t={t} face={look.label} fill={poster ? look.mark : fresh ? look.mark : look.muted} />
    </g>
  );
}
