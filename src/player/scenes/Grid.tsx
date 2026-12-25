import { useMemo } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { clamp, line } from "../geometry.ts";
import type { Look } from "../look.ts";
import { fit, measure } from "../text.ts";
import { Loop, type SceneProps, Txt, Wire, presence } from "./kit.tsx";

type Grid = SceneOf<"grid">;

/** Cell text after each beat. */
export function gridStates(scene: Grid): string[][][] {
  let cells = scene.rows.map((r) => scene.columns.map((_, i) => r.cells[i] ?? ""));
  return scene.beats.map((b) => {
    cells = cells.map((r) => [...r]);
    for (const s of b.set) if (cells[s.row] && s.col < scene.columns.length) cells[s.row]![s.col] = s.value;
    return cells;
  });
}

/** Highlighted cells as the fewest rectangles, so neighbours share one outline. */
export function highlightRuns(marks: Grid["beats"][number]["highlight"], rows: number, cols: number) {
  const hot = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => marks.some((m) => m.row === r && (m.col === undefined || m.col === c))));
  const full = (row: number, col: number, h: number, w: number) => row + h <= rows && col + w <= cols && Array.from({ length: h * w }, (_, i) => hot[row + Math.floor(i / w)]![col + (i % w)]).every(Boolean);
  const runs: { row: number; col: number; rows: number; cols: number }[] = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    if (!hot[row]![col]) continue;
    const grow = (wideFirst: boolean) => {
      let h = 1, w = 1;
      const wide = () => { while (full(row, col, h, w + 1)) w++; }, tall = () => { while (full(row, col, h + 1, w)) h++; };
      if (wideFirst) { wide(); tall(); } else { tall(); wide(); }
      return { row, col, rows: h, cols: w };
    };
    const a = grow(true), b = grow(false), run = b.rows * b.cols > a.rows * a.cols ? b : a;
    for (let r = 0; r < run.rows; r++) for (let c = 0; c < run.cols; c++) hot[row + r]![col + c] = false;
    runs.push(run);
  }
  return runs;
}

export function layoutGrid(scene: Grid, states: string[][][], w: number, h: number, look: Look) {
  const heads = scene.rows.some((r) => r.header);
  const texts = [
    ...(heads ? [scene.rows.map((r) => r.header ?? "")] : []),
    ...scene.columns.map((c, i) => [c, ...states.flatMap((s) => s.map((r) => r[i]!))]),
  ];
  // Give each column what it asks for, then share out the rest or squeeze evenly.
  const want = texts.map((col) => Math.max(30, ...col.map((t) => measure(t, 17, look.mono) + 18)));
  const total = want.reduce((a, b) => a + b, 0);
  const width = Math.min(w, Math.max(total, w));
  let widths = want.map((x) => (x * width) / total);
  if (total > width) {
    const floor = texts.map((col) => Math.max(26, Math.min(48, ...[Math.max(...col.flatMap((t) => t.split(" ")).map((t) => measure(t, 11, look.mono) + 7))])));
    const spare = Math.max(0, width - floor.reduce((a, b) => a + b, 0));
    const extra = want.map((x, i) => Math.max(0, x - floor[i]!)), sum = extra.reduce((a, b) => a + b, 0) || 1;
    widths = floor.map((x, i) => x + (extra[i]! / sum) * spare);
    const over = widths.reduce((a, b) => a + b, 0) / width;
    if (over > 1) widths = widths.map((x) => x / over);
  }
  const rowH = Math.min(76, h / (scene.rows.length + 1));
  const xs = widths.map((_, i) => (w - width) / 2 + widths.slice(0, i).reduce((a, b) => a + b, 0));
  return { heads, widths, xs, rowH, top: (h - rowH * (scene.rows.length + 1)) * 0.42, width, left: (w - width) / 2 };
}

export function GridScene({ scene, frame, look, w, h, seed }: SceneProps<Grid>) {
  const states = useMemo(() => gridStates(scene), [scene]);
  const g = useMemo(() => layoutGrid(scene, states, w, h, look), [scene, states, w, h, look]);
  const beat = scene.beats[frame.beat]!, before = scene.beats[frame.beat - 1];
  const at = g.heads ? 1 : 0;
  const poster = look.id === "poster", hand = look.id === "notebook";
  const gap = poster ? 3 : 0;
  const runs = useMemo(() => highlightRuns(beat.highlight, scene.rows.length, scene.columns.length), [beat, scene]);
  const rowY = (r: number) => g.top + g.rowH * (r + 1);
  const isHot = (b: typeof beat | undefined, r: number, c: number) => b?.highlight.some((x) => x.row === r && (x.col === undefined || x.col === c)) ?? false;
  const intro = (r: number) => (frame.beat === 0 ? clamp(look.appear(frame.ms - r * 60)) : 1);

  return (
    <g>
      {scene.columns.map((c, i) => {
        const x = g.xs[i + at]!, cw = g.widths[i + at]!;
        return (
          <Txt key={i} x={x + cw / 2} y={g.top + g.rowH / 2} t={fit(c, { w: cw - 6, h: g.rowH - 4, max: 18, face: look.label })} face={look.label}
            fill={poster ? look.ink : look.id === "nightboard" ? look.tones.a.edge : look.ink} opacity={intro(0)} />
        );
      })}
      {scene.rows.map((row, r) => (
        <g key={r} opacity={intro(r + 1)}>
          {g.heads && row.header && <Txt x={g.xs[0]! + g.widths[0]! / 2} y={rowY(r) + g.rowH / 2} t={fit(row.header, { w: g.widths[0]! - 6, h: g.rowH - 4, max: 14, face: look.label })} face={look.label} fill={look.muted} />}
          {scene.columns.map((_, c) => {
            const x = g.xs[c + at]!, cw = g.widths[c + at]!, y = rowY(r);
            const hi = presence(look, frame, (b) => isHot(scene.beats[b], r, c));
            const now = states[frame.beat]![r]![c]!, was = states[frame.beat - 1]?.[r]![c] ?? now;
            const isSet = beat.set.some((s) => s.row === r && s.col === c);
            const swap = isSet ? look.appear(frame.ms - 300) : 1;
            const flash = isSet ? clamp(swap) * (1 - 0.65 * clamp((frame.ms - 900) / 900)) : 0;
            const ink = poster ? (hi > 0.5 ? look.mark : look.tones.neutral.text) : look.id === "nightboard" && hi > 0.5 ? look.tones.b.hotText : look.ink;
            const text = (t: string, o: number, dy: number) => <Txt x={x + cw / 2} y={y + g.rowH / 2 + dy} t={fit(t, { w: cw - gap - 6, h: g.rowH - gap - 3, max: 20, face: look.mono })} face={look.mono} fill={ink} opacity={o} />;
            return (
              <g key={c}>
                {poster && <rect x={x + gap / 2} y={y + gap / 2} width={cw - gap} height={g.rowH - gap} fill={look.tones.neutral.fill} />}
                {flash > 0 && <rect x={x + gap / 2 + 1} y={y + gap / 2 + 1} width={cw - gap - 2} height={g.rowH - gap - 2} fill={look.tones.c.fill} opacity={flash} stroke={look.tones.c.edge} strokeWidth={2} />}
                {hi > 0 && !hand && <rect x={x + gap / 2 + 1} y={y + gap / 2 + 1} width={cw - gap - 2} height={g.rowH - gap - 2} fill={poster ? look.tones.neutral.text : look.tones.b.edge} opacity={clamp(hi)} />}
                {hi > 0 && hand && <rect x={x + 1} y={y + 1} width={cw - 2} height={g.rowH - 2} fill={look.tones.b.fill} opacity={clamp(hi) * 0.8} />}
                {isSet && was !== now && swap < 0.98 && text(was, clamp(1 - swap * 2), -swap * 12)}
                {text(now, isSet ? clamp(swap * 2 - 0.6) : 1, isSet ? (1 - swap) * 12 : 0)}
              </g>
            );
          })}
        </g>
      ))}
      {!poster && <Rules look={look} g={g} at={at} rows={scene.rows.length} k={frame.beat ? 1 : look.appear(frame.ms)} seed={seed} />}
      {hand && runs.map((r, i) => {
        const x = g.xs[r.col + at]!, rw = g.widths.slice(r.col + at, r.col + at + r.cols).reduce((a, b) => a + b, 0);
        const key = `${r.row}-${r.col}-${r.rows}-${r.cols}`;
        const same = before && highlightRuns(before.highlight, scene.rows.length, scene.columns.length).some((o) => `${o.row}-${o.col}-${o.rows}-${o.cols}` === key);
        return <g key={key} transform={`translate(${x + rw / 2} ${rowY(r.row) + (g.rowH * r.rows) / 2})`}><Loop look={look} square={r.rows > 1 || r.cols > 2} w={Math.min(rw + 8, w)} h={g.rowH * r.rows + 5} k={same ? 1 : look.appear(frame.ms - 300 - i * 160)} seed={`${seed}l${key}`} /></g>;
      })}
    </g>
  );
}

function Rules({ look, g, at, rows, k, seed }: { look: Look; g: ReturnType<typeof layoutGrid>; at: number; rows: number; k: number; seed: string }) {
  const left = g.xs[at]!, right = g.left + g.width, top = g.top + g.rowH, bottom = top + g.rowH * rows;
  const color = look.id === "notebook" ? look.tones.neutral.edge : look.rule;
  const rule = (key: string, pts: ReturnType<typeof line>, width: number) => <Wire key={key} look={look} pts={pts} k={k} head={false} color={color} width={width} seed={seed + key} />;
  return (
    <g>
      {Array.from({ length: rows + 1 }, (_, i) => rule(`h${i}`, line(left, top + i * g.rowH, right, top + i * g.rowH), i === 0 ? 2.2 : 1))}
      {g.xs.slice(at).map((x, i) => (i === 0 && look.id === "nightboard" ? null : rule(`v${i}`, line(x, top, x, bottom), 1)))}
      {look.id === "notebook" && rule("end", line(right, top, right, bottom), 1)}
    </g>
  );
}
