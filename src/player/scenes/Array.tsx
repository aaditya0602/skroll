import { useMemo } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { clamp, lerp, line } from "../geometry.ts";
import type { Look } from "../look.ts";
import { MIN_TEXT, NARROW, fit, measure } from "../text.ts";
import { Loop, type SceneProps, Tile, Txt, Wire, presence } from "./kit.tsx";

type ArrayS = SceneOf<"array">;
type Beat = ArrayS["beats"][number];
interface Tag { lane: number; x: number; row: number; w: number; /** Draws its own arrow, because no tag above it points at the same place. */ stem: boolean }
const LANE = 22;

/** Name tags under the array. A tag that would touch another drops to the next lane. */
function placeTags(beat: Beat, look: Look, w: number, target: (i: number) => { x: number; row: number }): Record<string, Tag> {
  const placed: Record<string, Tag> = {};
  for (const [name, i] of Object.entries(beat.pointers)) {
    const { x, row } = target(i), tw = Math.max(26, measure(name, 13, look.label) + 14), cx = clamp(x, tw / 2, w - tw / 2);
    const others = Object.values(placed).filter((o) => o.row === row);
    let lane = 0;
    while (others.some((o) => o.lane === lane && Math.abs(clamp(o.x, o.w / 2, w - o.w / 2) - cx) < (o.w + tw) / 2 + 5)) lane++;
    placed[name] = { lane, x, row, w: tw, stem: !others.some((o) => o.x === x) };
  }
  return placed;
}

/**
 * Widths for memory blocks: in proportion to size, on one scale for the whole scene, so the fullest
 * beat fills the strip. A block too narrow for its label gets the label's width and the rest give way.
 */
export function stripWidths(scene: ArrayS, w: number, look: Look): Record<string, number> {
  const total = (width: (i: ArrayS["items"][number]) => number) => Math.max(...scene.beats.map((b) => b.order.reduce((s, id) => { const item = scene.items.find((i) => i.id === id); return s + (item ? width(item) : 0); }, 0)));
  const floors = [
    (label: string) => measure(label, 14, look.mono) + 10,
    (label: string) => measure(label, 12, look.mono) + 7,
    (label: string) => measure(label, MIN_TEXT, NARROW) + 6,
  ].map((f) => (i: ArrayS["items"][number]) => Math.max(18, f(i.label)));
  const floor = floors.find((f) => total(f) <= w * 0.8) ?? floors.at(-1)!;
  if (total(floor) >= w) { const k = w / total(floor); return Object.fromEntries(scene.items.map((i) => [i.id, floor(i) * k])); }
  let lo = 0, hi = w;
  for (let n = 0; n < 40; n++) { const mid = (lo + hi) / 2; if (total((i) => Math.max(floor(i), i.size! * mid)) > w) hi = mid; else lo = mid; }
  return Object.fromEntries(scene.items.map((i) => [i.id, Math.max(floor(i), i.size! * lo)]));
}

export function layoutArray(scene: ArrayS, w: number, h: number, look: Look) {
  const strip = scene.items.every((i) => i.size !== undefined);
  const past = scene.beats.length - 1;
  const n = Math.max(...scene.beats.map((b) => b.order.length));
  const widest = Math.max(...scene.items.map((i) => measure(i.label, 12, look.mono)));
  const rows = !strip && widest + 8 > w / n ? 2 : 1;
  const per = Math.ceil(n / rows);
  const cw = Math.min(w / per, 68);
  const widths = strip ? stripWidths(scene, w, look) : {};
  /** Where each block of a beat starts; the last entry is the end of the strip. */
  const edges = strip ? scene.beats.map((b) => b.order.reduce((xs, id) => [...xs, xs.at(-1)! + (widths[id] ?? 0)], [0])) : [];
  const slotX = (i: number) => (w - per * cw) / 2 + (i % per) * cw + cw / 2;
  const tags = scene.beats.map((b, n) => placeTags(b, look, w, (i) => (strip ? { x: edges[n]![Math.min(i, b.order.length)]!, row: 0 } : { x: slotX(i), row: Math.floor(i / per) })));
  const lanes = Math.max(0, ...tags.flatMap((t) => Object.values(t).map((x) => x.lane + 1)));

  const box = strip ? clamp(h * 0.17, 46, 78) : Math.min(cw - (rows > 1 ? 8 : 4), 60);
  /** From the bottom of a box to the tip of a pointer. Index numbers sit in between. */
  const drop = strip ? 5 : 22;
  const rowH = box + drop + (lanes ? 16 + lanes * LANE : 0);
  const mini = Math.min((w - 48) / n, 40), shrink = (w - 48) / Math.max(1, ...edges.map((e) => e.at(-1)!));
  // The trace of earlier steps uses whatever height is left, within reason.
  const miniH = clamp((h - rowH - 50) / Math.max(1, past) - 7, 23, 34);
  const readable = strip ? scene.items.every((i) => measure(i.label, MIN_TEXT, NARROW) + 4 <= widths[i.id]! * shrink) : rows === 1 && widest * (11 / 12) + 5 < mini;
  const steps = readable ? Math.max(0, Math.min(past, Math.floor((h - rowH - 40) / (miniH + 5)))) : 0;
  const total = rows * rowH + (rows - 1) * 14 + (steps > 0 ? 30 + steps * (miniH + 5) : 0);
  const top = Math.max(0, (h - total) * 0.45);
  const slot = (i: number) => ({ x: slotX(i), y: top + Math.floor(i / per) * (rowH + 14) + box / 2 });
  return { strip, widths, edges, tags, box, drop, slot, rowY: (row: number) => top + row * (rowH + 14) + box / 2, steps, mini, shrink, miniH, logTop: top + rowH + 30 };
}
type Layout = ReturnType<typeof layoutArray>;

export function ArrayScene({ scene, frame, look, w, h, seed }: SceneProps<ArrayS>) {
  const g = useMemo(() => layoutArray(scene, w, h, look), [scene, w, h, look]);
  const beat = scene.beats[frame.beat]!, before = scene.beats[frame.beat - 1];
  const k = look.move(frame.ms);
  const firstLog = Math.max(0, frame.beat - g.steps);

  return (
    <g>
      {g.strip ? <Strip scene={scene} frame={frame} look={look} g={g} seed={seed} /> : <>
        {Array.from({ length: beat.order.length }, (_, i) => {
          const s = g.slot(i);
          return <Txt key={i} x={s.x} y={s.y + g.box / 2 + 13} t={{ size: 11, lines: [String(i)] }} face={look.mono} fill={look.muted} />;
        })}
        {scene.items.map((item) => {
          const to = beat.order.indexOf(item.id), from = before?.order.indexOf(item.id) ?? -1;
          const on = presence(look, frame, (b) => scene.beats[b]!.order.includes(item.id), Math.max(0, to));
          if (!on) return null;
          const b = g.slot(to < 0 ? from : to), a = g.slot(from < 0 ? to : from);
          const travel = to >= 0 && from >= 0 ? to - from : 0;
          const x = lerp(a.x, b.x, k), y = lerp(a.y, b.y, k) - Math.sign(-travel) * Math.sin(Math.PI * clamp(k)) * (travel ? Math.min(g.box * 0.95, 20 + Math.abs(travel) * 9) : 0);
          const dim = presence(look, frame, (i) => scene.beats[i]!.dim.includes(item.id));
          return (
            <Tile key={item.id} look={look} x={x} y={y} w={g.box} h={g.box} label={item.label} max={22} face={look.mono} seed={seed + item.id}
              k={on} hi={presence(look, frame, (i) => scene.beats[i]!.highlight.includes(item.id))} opacity={1 - 0.6 * clamp(dim)} loop={false} ring />
          );
        })}
      </>}
      <Pointers scene={scene} frame={frame} look={look} g={g} w={w} />
      {/* A trace of earlier steps, so the learner can compare states without rewinding. */}
      {g.steps > 0 && scene.beats.slice(firstLog, frame.beat).map((b, i) => {
        const y = g.logTop + i * (g.miniH + 5) + g.miniH / 2;
        const fresh = firstLog + i === frame.beat - 1 ? clamp(look.appear(frame.ms - 200)) : 1;
        const left = g.strip ? 48 : 44 + (w - 48 - b.order.length * g.mini) / 2;
        return (
          <g key={firstLog + i} opacity={fresh}>
            <Txt x={left - 8} y={y} anchor="end" t={{ size: 11, lines: [`Step ${firstLog + i + 1}`] }} face={look.body} fill={look.muted} />
            {b.order.map((id, c) => {
              const hot = b.highlight.includes(id), dim = b.dim.includes(id);
              const x = left + (g.strip ? g.edges[firstLog + i]![c]! * g.shrink : c * g.mini), bw = g.strip ? g.widths[id]! * g.shrink : g.mini, gap = g.strip ? 0.5 : 1;
              return (
                <g key={id} opacity={dim ? 0.55 : 1}>
                  <rect x={x + gap} y={y - g.miniH / 2} width={bw - gap * 2} height={g.miniH} fill={hot ? look.tones.b.fill : look.panel} stroke={hot ? look.tones.b.edge : look.rule} strokeWidth={look.id === "poster" ? 0 : 1} />
                  <Txt x={x + bw / 2} y={y} t={fit(scene.items.find((x) => x.id === id)?.label ?? "", { w: bw - 4, max: 14, face: look.mono, lines: 1 })} face={look.mono} fill={hot ? look.tones.b.text : look.ink} />
                </g>
              );
            })}
          </g>
        );
      })}
    </g>
  );
}

function Pointers({ scene, frame, look, g, w }: { scene: ArrayS; frame: SceneProps<ArrayS>["frame"]; look: Look; g: Layout; w: number }) {
  const k = look.move(frame.ms), now = g.tags[frame.beat]!, was = g.tags[frame.beat - 1];
  const shown = [...new Set(scene.beats.flatMap((b) => Object.keys(b.pointers)))].flatMap((name) => {
    const on = presence(look, frame, (b) => name in scene.beats[b]!.pointers), b = now[name] ?? was?.[name], a = was?.[name] ?? b;
    if (!on || !a || !b) return [];
    const x = lerp(a.x, b.x, k), y = lerp(g.rowY(a.row), g.rowY(b.row), k) + g.box / 2 + g.drop;
    return [{ name, on: clamp(on), x, y, w: b.w, tx: clamp(x, b.w / 2, w - b.w / 2), ty: y + 16 + lerp(a.lane, b.lane, k) * LANE, stem: b.stem }];
  });
  return (
    <g>
      {/* Arrows go behind every tag, so a long one never crosses a name. */}
      {shown.map((p) => p.stem && <Wire key={p.name} look={look} pts={line(p.x, p.ty + 2, p.x, p.y + 1)} color={look.mark} width={look.stroke} seed={p.name} opacity={p.on} />)}
      {shown.map((p) => (
        <g key={p.name} opacity={p.on}>
          <rect x={p.tx - p.w / 2} y={p.ty} width={p.w} height={20} fill={look.mark} rx={look.id === "poster" ? 0 : look.id === "notebook" ? 6 : 2} />
          <Txt x={p.tx} y={p.ty + 10} t={{ size: 13, lines: [p.name] }} face={look.label} fill={look.markText} />
        </g>
      ))}
    </g>
  );
}

interface Span { at: number; size: number; x0: number; x1: number }
/** Both the address range and the drawn range of every block in a beat. */
function spansOf(scene: ArrayS, g: Pick<Layout, "edges">, beat: number): Map<string, Span> {
  const spans = new Map<string, Span>();
  let at = 0;
  scene.beats[beat]?.order.forEach((id, i) => {
    const size = scene.items.find((x) => x.id === id)?.size ?? 0;
    spans.set(id, { at, size, x0: g.edges[beat]![i]!, x1: g.edges[beat]![i + 1]! });
    at += size;
  });
  return spans;
}
/** Where an address is drawn. */
function project(spans: Map<string, Span>, at: number): number {
  let end = 0;
  for (const s of spans.values()) { if (at < s.at + s.size) return lerp(s.x0, s.x1, (at - s.at) / s.size); end = s.x1; }
  return end;
}

/**
 * Where every block is `k` of the way into a beat. A block that is new starts on the addresses it
 * covers, so a split opens inside the old block; one that is gone ends there, so a merge closes over it.
 */
export function stripFrame(scene: ArrayS, g: Pick<Layout, "edges">, beat: number, k: number) {
  const now = spansOf(scene, g, beat), was = beat ? spansOf(scene, g, beat - 1) : now;
  const kept = [...was.keys()].filter((id) => now.has(id)), keptNow = [...now.keys()].filter((id) => was.has(id));
  return scene.items.flatMap((item) => {
    const n = now.get(item.id), p = was.get(item.id), s = n ?? p;
    if (!s) return [];
    const a = p ?? { x0: project(was, s.at), x1: project(was, s.at + s.size) }, b = n ?? { x0: project(now, s.at), x1: project(now, s.at + s.size) };
    return [{ item, state: n && p ? "kept" as const : n ? "new" as const : "gone" as const, x0: lerp(a.x0, b.x0, k), x1: lerp(a.x1, b.x1, k), hops: !!n && !!p && kept.indexOf(item.id) !== keptNow.indexOf(item.id) }];
  });
}

/** Memory drawn to scale: one unbroken strip of blocks. */
function Strip({ scene, frame, look, g, seed }: { scene: ArrayS; frame: SceneProps<ArrayS>["frame"]; look: Look; g: Layout; seed: string }) {
  const k = look.move(frame.ms), fade = clamp(look.appear(frame.ms)), cy = g.rowY(0);
  const beat = scene.beats[frame.beat]!, before = scene.beats[frame.beat - 1];
  const blocks = stripFrame(scene, g, frame.beat, clamp(k));
  // Old blocks stay solid underneath until the new ones have covered them.
  const layer = { gone: 0, kept: 1, new: 2 };
  const runs = (b: Beat | undefined) => (b?.order ?? []).reduce<string[][]>((all, id, i, order) => { if (!b!.highlight.includes(id)) return all; if (i && b!.highlight.includes(order[i - 1]!) && all.length) all.at(-1)!.push(id); else all.push([id]); return all; }, []);
  const old = new Set(runs(before).map(String));
  return (
    <g>
      {blocks.filter((b) => b.state !== "gone" || fade < 1).sort((a, b) => layer[a.state] - layer[b.state]).map(({ item, state, x0, x1, hops }) => {
        // A sliver of background keeps two highlighted neighbours apart.
        const bw = x1 - x0 - (look.id === "notebook" ? 0 : 2.5);
        if (bw < 1) return null;
        const intro = frame.beat ? 1 : look.appear(frame.ms - beat.order.indexOf(item.id) * look.stagger);
        const dim = presence(look, frame, (i) => scene.beats[i]!.dim.includes(item.id));
        const replaced = state === "gone" && blocks.some((b) => b.state === "new" && b.x0 < x1 - 1 && b.x1 > x0 + 1);
        const opacity = (state === "new" && frame.beat ? fade : state === "gone" && !replaced ? 1 - fade : 1) * (1 - 0.6 * clamp(dim));
        // During a split or merge the old label leaves before the new one arrives.
        const relabel = frame.beat && (state === "new" || replaced) ? { from: item.label, swap: state === "new" ? 0.5 + Math.max(0, fade - 0.5) : Math.min(0.5, fade) } : {};
        return <Tile key={item.id} {...relabel} look={look} x={(x0 + x1) / 2} y={cy - (hops ? Math.sin(Math.PI * clamp(k)) * g.box * 0.9 : 0)} w={bw} h={g.box} label={item.label} max={22} face={look.mono} seed={seed + item.id}
          k={intro} hi={presence(look, frame, (i) => scene.beats[i]!.highlight.includes(item.id))} opacity={opacity} loop={false} />;
      })}
      {runs(beat).map((ids) => {
        const inRun = blocks.filter((b) => ids.includes(b.item.id)), x0 = Math.min(...inRun.map((b) => b.x0)), x1 = Math.max(...inRun.map((b) => b.x1));
        return <g key={String(ids)} transform={`translate(${(x0 + x1) / 2} ${cy})`}><Loop look={look} square w={x1 - x0 + 4} h={g.box + 12} k={old.has(String(ids)) ? 1 : look.appear(frame.ms - 350)} seed={seed + ids} /></g>;
      })}
    </g>
  );
}
