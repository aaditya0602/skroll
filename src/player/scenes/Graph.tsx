import { useMemo } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { type Pt, type Rect, type ShapeKind, clamp, inside, lengthOf, lerp, overlap, partial, union, uniq } from "../geometry.ts";
import type { Look } from "../look.ts";
import { type Fit, fit, measure } from "../text.ts";
import { type SceneProps, Shape, Tile, Txt, Wire, presence } from "./kit.tsx";

type Graph = SceneOf<"graph">;
interface Placed { rects: Record<string, Rect>; edges: Record<string, { pts: Pt[]; label?: { x: number; y: number; w: number; h: number; t: Fit } }> }

const center = (r: Rect): Pt => [r.x + r.w / 2, r.y + r.h / 2];

/** Is the point inside the drawn shape, not just its box? */
function within(p: Pt, r: Rect, kind: ShapeKind, pad: number) {
  const [cx, cy] = center(r);
  const dx = Math.abs(p[0] - cx) / (r.w / 2 + pad), dy = Math.abs(p[1] - cy) / (r.h / 2 + pad);
  return kind === "circle" ? dx * dx + dy * dy < 1 : kind === "diamond" ? dx + dy < 1 : dx < 1 && dy < 1;
}

export function layoutGraph(scene: Graph, w: number, h: number, look: Look): Placed {
  const cols = uniq(scene.nodes.map((n) => n.col)).sort((a, b) => a - b), rows = uniq(scene.nodes.map((n) => n.row)).sort((a, b) => a - b);
  const cw = w / cols.length, ch = Math.min(h / rows.length, 170);
  const top = (h - ch * rows.length) / 2;
  const at = Object.fromEntries(scene.nodes.map((n) => [n.id, n]));
  const sideways = scene.edges.some((e) => at[e.from]?.row === at[e.to]?.row && e.from !== e.to);
  const labelled = scene.edges.some((e) => e.label && at[e.from]?.row === at[e.to]?.row);
  const gapX = cols.length === 1 ? 0 : sideways ? (labelled ? 46 : 34) - (cols.length > 2 ? 10 : 0) : 14;
  const need = Math.max(...scene.nodes.map((n) => Math.max(measure(n.label, 17, look.label), measure(n.sub ?? "", 13, look.body)) * (n.shape === "diamond" ? 1.5 : n.shape === "circle" ? 1.3 : 1) + 22));
  const nw = Math.min(cw - gapX, Math.max(need, 72), 210);
  const nh = Math.min(ch - Math.max(25, ch * 0.38), 88);
  const rects: Placed["rects"] = {};
  for (const n of scene.nodes) {
    const tall = n.shape === "diamond" ? Math.min(1.22, (ch - 20) / nh) : 1;
    const wide = n.shape === "circle" ? Math.min(nw, nh * 1.7) : nw;
    rects[n.id] = { x: cw * (cols.indexOf(n.col) + 0.5) - wide / 2, y: top + ch * (rows.indexOf(n.row) + 0.5) - (nh * tall) / 2, w: wide, h: nh * tall };
  }

  const edges: Placed["edges"] = {};
  const drawn: Pt[] = [];
  const pad = look.id === "poster" ? 3 : 4;
  for (const e of scene.edges) {
    const a = rects[e.from], b = rects[e.to];
    if (!a || !b) continue;
    if (e.from === e.to) {
      const [x, y] = [a.x + a.w, a.y + a.h / 2], s = Math.min(24, w - x + 8);
      edges[e.id] = { pts: Array.from({ length: 17 }, (_, i) => { const t = -Math.PI / 2 + (i / 16) * Math.PI; return [x + pad + Math.cos(t) * s, y + Math.sin(t) * a.h * 0.32] as Pt; }) };
      continue;
    }
    const twin = scene.edges.some((o) => o !== e && ((o.from === e.to && o.to === e.from) || (o.from === e.from && o.to === e.to)));
    const [ax, ay] = center(a), [bx, by] = center(b);
    const dist = Math.hypot(bx - ax, by - ay);
    const nx = -(by - ay) / dist, ny = (bx - ax) / dist;
    let best: { pts: Pt[]; score: number } | undefined;
    for (const bend of twin ? [14, 20, -14, 30, -30, 60, -60, 90, -90] : [0, 24, -24, 44, -44, 70, -70, 100, -100, 140, -140]) {
      const mx = (ax + bx) / 2 + nx * bend * 2, my = (ay + by) / 2 + ny * bend * 2;
      const all = Array.from({ length: 49 }, (_, i): Pt => {
        const t = i / 48, u = 1 - t;
        return [u * u * ax + 2 * u * t * mx + t * t * bx, u * u * ay + 2 * u * t * my + t * t * by];
      });
      const pts = all.filter((p) => !within(p, a, at[e.from]!.shape, pad) && !within(p, b, at[e.to]!.shape, pad));
      if (pts.length < 2) continue;
      let score = Math.abs(bend) * 0.06 + (twin && bend < 0 ? 0.5 : 0);
      for (const p of pts) {
        for (const n of scene.nodes) if (n.id !== e.from && n.id !== e.to && inside(p, rects[n.id]!, 5)) score += 10;
        if (p[0] < 2 || p[0] > w - 2 || p[1] < 0 || p[1] > h) score += 10;
        if (drawn.some((q) => Math.abs(q[0] - p[0]) < 5 && Math.abs(q[1] - p[1]) < 5)) score += 0.5;
      }
      if (!best || score < best.score) best = { pts, score };
    }
    const pts = best?.pts ?? [[ax, ay], [bx, by]];
    drawn.push(...pts);
    edges[e.id] = { pts };
  }

  const taken = Object.values(rects);
  for (const e of scene.edges) {
    const edge = edges[e.id];
    if (!edge || !e.label) continue;
    const len = lengthOf(edge.pts);
    let best: { box: Rect; t: Fit; score: number } | undefined;
    for (const width of [110, 72, 52]) {
      const t = fit(e.label, { w: width, max: 13, min: 11, face: look.body, lines: width === 110 ? 1 : 3 });
      const lw = Math.max(...t.lines.map((l) => measure(l, t.size, t.face ?? look.body))) + 8, lh = t.lines.length * t.size * 1.18 + 3;
      for (const k of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
        const { tip, angle } = partial(edge.pts, k);
        const clear = Math.abs(Math.sin(angle)) * lw / 2 + Math.abs(Math.cos(angle)) * lh / 2 + 7;
        for (const side of [0, 1, -1, 1.6, -1.6, 2.4, -2.4]) {
          const x = clamp(tip[0] - Math.sin(angle) * clear * side, lw / 2, w - lw / 2), y = clamp(tip[1] + Math.cos(angle) * clear * side, lh / 2, h - lh / 2);
          const box = { x: x - lw / 2, y: y - lh / 2, w: lw, h: lh };
          const covers = edge.pts.filter((p) => inside(p, box)).length / edge.pts.length;
          let score = Math.abs(k - 0.5) * 3 + Math.abs(side) * 1.2 + (covers > 0.45 ? covers * 12 : 0) + (t.size < 13 ? 1 : 0) + (len < 1 ? 5 : 0) + (t.broke ? 60 : 0);
          for (const r of taken) score += overlap(box, r) * 0.5;
          for (const o of scene.edges) if (o.id !== e.id) for (const p of edges[o.id]?.pts ?? []) if (inside(p, box, 1)) score += 1.2;
          if (!best || score < best.score) best = { box, t, score };
        }
      }
    }
    const { box, t } = best!;
    taken.push(box);
    edge.label = { x: box.x + box.w / 2, y: box.y + box.h / 2, w: box.w, h: box.h, t };
  }
  return { rects, edges };
}

/** What is on screen in each beat, plus labels after every relabel. */
export function graphStates(scene: Graph) {
  const mentioned = new Set(scene.beats.flatMap((b) => b.show));
  const on = new Set(scene.nodes.filter((n) => !mentioned.has(n.id)).map((n) => n.id));
  const labels: Record<string, string> = {};
  return scene.beats.map((b) => {
    b.show.forEach((id) => on.add(id));
    b.hide.forEach((id) => on.delete(id));
    Object.assign(labels, b.relabel);
    const edges = scene.edges.filter((e) => on.has(e.from) && on.has(e.to) && (on.has(e.id) || (!mentioned.has(e.id) && !b.hide.includes(e.id))));
    return { on: new Set([...scene.nodes.filter((n) => on.has(n.id)).map((n) => n.id), ...edges.map((e) => e.id)]), labels: { ...labels } };
  });
}

/** Consecutive flow edges that share a node are travelled by one token. */
export function flowChains(scene: Graph, flow: string[]): string[][] {
  const edge = Object.fromEntries(scene.edges.map((e) => [e.id, e]));
  const chains: string[][] = [];
  for (const id of flow.filter((f) => edge[f])) {
    const last = chains.at(-1);
    if (last && edge[last.at(-1)!]!.to === edge[id]!.from) last.push(id);
    else chains.push([id]);
  }
  return chains;
}

export function GraphScene({ scene, frame, look, w, h, seed }: SceneProps<Graph>) {
  const placed = useMemo(() => layoutGraph(scene, w, h, look), [scene, w, h, look]);
  const states = useMemo(() => graphStates(scene), [scene]);
  const beat = scene.beats[frame.beat]!, before = scene.beats[frame.beat - 1];
  const state = states[frame.beat]!;

  // Camera: fill the frame with what is visible so early beats are not a small drawing in a big void.
  const view = (i: number) => {
    const on = states[i]!.on;
    const boxes = scene.nodes.filter((n) => on.has(n.id)).map((n) => placed.rects[n.id]!);
    for (const e of scene.edges) {
      const g = placed.edges[e.id];
      if (!on.has(e.id) || !g) continue;
      const xs = g.pts.map((p) => p[0]), ys = g.pts.map((p) => p[1]);
      boxes.push(union([{ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }, ...(g.label ? [{ x: g.label.x - g.label.w / 2, y: g.label.y - g.label.h / 2, w: g.label.w, h: g.label.h }] : [])]));
    }
    if (!boxes.length) return { x: w / 2, y: h / 2, s: 1 };
    const b = union(boxes);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2, s: clamp(Math.min((w - 20) / b.w, (h - 24) / b.h), 1, 1.5) };
  };
  const cam = view(frame.beat), old = frame.beat ? view(frame.beat - 1) : cam;
  const k = look.move(frame.ms);
  const s = lerp(old.s, cam.s, k), cx = lerp(old.x, cam.x, k), cy = lerp(old.y, cam.y, k);

  const order = (id: string) => Math.max(0, beat.show.indexOf(id));
  const hot = (id: string) => {
    const now = beat.highlight.includes(id), was = before?.highlight.includes(id) ?? false;
    const e = look.appear(frame.ms - (now && !was ? 260 : 0));
    return now === was ? Number(now) : now ? e : clamp(1 - e);
  };
  const settled = frame.ms === Infinity;

  return (
    <g transform={`translate(${w / 2} ${h / 2}) scale(${s.toFixed(4)}) translate(${-cx} ${-cy})`}>
      {scene.edges.map((e) => {
        const g = placed.edges[e.id];
        const on = presence(look, frame, (b) => states[b]!.on.has(e.id), order(e.id));
        if (!g || !on) return null;
        const flowing = beat.flow.includes(e.id);
        const hi = Math.max(hot(e.id), flowing ? clamp(frame.ms / 300) : 0);
        return (
          <g key={e.id}>
            <Wire look={look} pts={g.pts} k={on} dashed={e.dashed} seed={seed + e.id} />
            {hi > 0.01 && <Wire look={look} pts={g.pts} k={on} dashed={e.dashed} seed={seed + e.id} color={look.mark} width={look.stroke + 1.5} opacity={hi} />}
          </g>
        );
      })}
      {scene.nodes.map((n) => {
        const r = placed.rects[n.id]!;
        const label = state.labels[n.id] ?? n.label, was = states[frame.beat - 1]?.labels[n.id] ?? n.label;
        return (
          <Tile key={n.id} look={look} kind={n.shape} tone={n.tone} x={r.x + r.w / 2} y={r.y + r.h / 2} w={r.w} h={r.h} label={label} sub={n.sub}
            k={presence(look, frame, (b) => states[b]!.on.has(n.id), order(n.id))} hi={hot(n.id)} seed={seed + n.id} max={18}
            from={label !== was && !settled ? was : undefined} swap={look.appear(frame.ms - 200)} />
        );
      })}
      {scene.edges.map((e) => {
        const label = placed.edges[e.id]?.label;
        const on = presence(look, frame, (b) => states[b]!.on.has(e.id), order(e.id) + 1);
        if (!label || on <= 0.01) return null;
        return (
          <g key={e.id} opacity={clamp(on)}>
            <rect x={label.x - label.w / 2} y={label.y - label.h / 2} width={label.w} height={label.h} fill={look.bg} rx={2} />
            <Txt x={label.x} y={label.y} t={label.t} face={look.body} fill={look.id === "notebook" ? look.mark : look.ink} />
          </g>
        );
      })}
      {!settled && flowChains(scene, beat.flow).map((chain, i) => {
        const time = (frame.ms - 450) / (1150 * chain.length);
        if (time < 0) return null;
        const at = (time % 1) * chain.length;
        const g = placed.edges[chain[Math.floor(at)]!];
        if (!g) return null;
        const t = at % 1, eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        return <Token key={i} look={look} pts={g.pts} k={eased} seed={seed + i} />;
      })}
    </g>
  );
}

function Token({ look, pts, k, seed }: { look: Look; pts: Pt[]; k: number; seed: string }) {
  const { tip } = partial(pts, k);
  const fade = clamp(Math.min(k, 1 - k) * 9), size = clamp(lengthOf(pts) / 60, 0.45, 1);
  if (look.id === "nightboard") {
    return <g opacity={fade}>{[0, 0.05, 0.1, 0.15].map((lag, i) => { const p = partial(pts, k - lag).tip; return <circle key={i} cx={p[0]} cy={p[1]} r={(5 - i) * size} fill={look.mark} opacity={1 - i * 0.27} />; })}</g>;
  }
  return (
    <g transform={`translate(${tip[0]} ${tip[1]}) scale(${size})`} opacity={fade}>
      {look.id === "poster" ? <circle r={9} fill={look.mark} stroke={look.markText} strokeWidth={3} /> : <><circle r={6} fill={look.mark} /><Shape look={{ ...look, tones: { ...look.tones, neutral: { ...look.tones.neutral, fill: "none", edge: look.mark } } }} kind="circle" w={17} h={16} seed={seed} /></>}
    </g>
  );
}
