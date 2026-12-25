import { useMemo } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { type Pt, type Rect, clamp, lerp, line, outline } from "../geometry.ts";
import type { Look } from "../look.ts";
import { fit, measure } from "../text.ts";
import { Chips, type SceneProps, Tile, Txt, Wire, chipRows, presence } from "./kit.tsx";

type Containers = SceneOf<"containers">;
interface Slot { x: number; y: number; w: number; h: number }
interface Bin { rect: Rect; slots: Slot[] }

/** Values persist until a later beat changes them. */
export function varStates(beats: { vars: Record<string, string> }[]) {
  let all: Record<string, string> = {};
  return beats.map((b) => (all = { ...all, ...b.vars }));
}

interface Pack { head: number; pad: number; gap: number; row: number }
const ROOMY: Pack = { head: 24, pad: 8, gap: 5, row: 44 };
const TIGHT: Pack = { head: 19, pad: 4, gap: 3, row: 24 };

export function layoutContainers(scene: Containers, w: number, h: number, look: Look): { bins: Record<string, Bin>; head: number } {
  const count = (id: string) => Math.max(1, scene.containers.find((c) => c.id === id)!.capacity ?? 0, ...scene.beats.map((b) => b.place[id]?.length ?? 0));
  const widest = Math.max(...scene.items.map((i) => measure(i.label, 13, look.label))) + 16;
  const stacks = scene.containers.filter((c) => c.layout === "stack"), others = scene.containers.filter((c) => c.layout !== "stack");
  const beside = stacks.length === 1 && others.length > 0;
  const GAP = 12;

  const build = (p: Pack) => {
    const bins: Record<string, Bin> = {};
    const need = Math.min(p === TIGHT ? 76 : 104, widest);
    const per = (id: string, width: number) => Math.max(1, Math.min(count(id), Math.floor((width - p.pad * 2 + p.gap) / (need + p.gap))));
    const chrome = p.head + p.pad * 2;
    const shelfH = (id: string, width: number, row: number) => { const rows = Math.ceil(count(id) / per(id, width)); return chrome + rows * (row + p.gap) - p.gap; };
    const stackH = (n: number, row: number) => chrome + n * (row + p.gap) - p.gap;

    const shelves = (list: typeof others, area: Rect) => {
      if (!list.length) return;
      const room = area.h - GAP * (list.length - 1);
      let row = 66;
      while (row > 17 && list.reduce((s, c) => s + shelfH(c.id, area.w, row), 0) > room) row--;
      let y = area.y + Math.max(0, (room - list.reduce((s, c) => s + shelfH(c.id, area.w, row), 0)) / 2);
      for (const c of list) {
        const k = per(c.id, area.w), sw = Math.min((area.w - p.pad * 2 - p.gap * (k - 1)) / k, 130), rh = shelfH(c.id, area.w, row);
        bins[c.id] = { rect: { x: area.x, y, w: area.w, h: rh }, slots: Array.from({ length: count(c.id) }, (_, i) => ({ x: area.x + p.pad + (i % k) * (sw + p.gap) + sw / 2, y: y + p.head + p.pad + Math.floor(i / k) * (row + p.gap) + row / 2, w: sw, h: row })) };
        y += rh + GAP;
      }
    };
    const columns = (area: Rect) => {
      const cw = (area.w - GAP * (stacks.length - 1)) / stacks.length, most = Math.max(...stacks.map((c) => count(c.id)));
      let row = 64;
      while (row > 14 && stackH(most, row) > area.h) row--;
      stacks.forEach((c, i) => {
        const n = count(c.id), rh = stackH(most, row), rw = Math.min(cw, 190);
        const x = area.x + i * (cw + GAP) + (cw - rw) / 2, y = area.y + Math.max(0, (area.h - rh) / 2);
        bins[c.id] = { rect: { x, y, w: rw, h: rh }, slots: Array.from({ length: n }, (_, j) => ({ x: x + rw / 2, y: y + rh - p.pad - row / 2 - j * (row + p.gap), w: rw - p.pad * 2, h: row })) };
      });
    };

    if (!others.length) columns({ x: 0, y: 0, w, h });
    else if (!stacks.length) shelves(others, { x: 0, y: 0, w, h });
    else if (beside) {
      const sw = Math.max(w * 0.4, Math.min(w * 0.46, need + p.pad * 2));
      columns({ x: 0, y: 0, w: sw, h });
      shelves(others, { x: sw + 14, y: 0, w: w - sw - 14, h });
    } else {
      const a = stackH(Math.max(...stacks.map((c) => count(c.id))), p === TIGHT ? 15 : 34), b = others.reduce((s, c) => s + shelfH(c.id, w, p.row), 0) + GAP * (others.length - 1);
      const sh = ((h - GAP) * a) / (a + b);
      columns({ x: 0, y: 0, w, h: sh });
      shelves(others, { x: 0, y: sh + GAP, w, h: h - sh - GAP });
    }
    const low = Math.max(...Object.values(bins).map((b) => b.rect.y + b.rect.h));
    const crossing = stacks.some((s) => others.some((o) => !beside && bins[s.id]!.rect.y + bins[s.id]!.rect.h > bins[o.id]!.rect.y));
    return { bins, head: p.head, bad: low > h + 1 || crossing || Object.values(bins).some((b) => b.slots.some((s) => s.h < 17)) };
  };
  const roomy = build(ROOMY);
  return roomy.bad ? build(TIGHT) : roomy;
}

export function ContainersScene({ scene, frame, look, w, h, seed }: SceneProps<Containers>) {
  const vars = useMemo(() => varStates(scene.beats), [scene]);
  const chips = useMemo(() => {
    const names = [...new Set(scene.beats.flatMap((b) => Object.keys(b.vars)))];
    return chipRows(look, names, (n) => scene.beats.map((b) => b.vars[n] ?? "").reduce((a, b) => (b.length > a.length ? b : a), ""), w);
  }, [scene, look, w]);
  const top = chips.h ? chips.h + (h < 330 ? 6 : 14) : 0;
  const { bins, head } = useMemo(() => layoutContainers(scene, w, h - top, look), [scene, w, h, top, look]);

  const where = (b: number, id: string) => {
    const place = scene.beats[b]?.place;
    if (!place) return undefined;
    for (const [bin, ids] of Object.entries(place)) if (ids.includes(id) && bins[bin]) return { slot: bins[bin].slots[ids.indexOf(id)]!, bin };
    return undefined;
  };

  return (
    <g>
      <Chips look={look} rows={chips.rows} frame={frame} valueAt={(n, b) => vars[b]?.[n]} seed={seed} />
      <g transform={`translate(0 ${top})`}>
        {scene.containers.map((c) => <BinShape key={c.id} head={head} look={look} bin={bins[c.id]!} c={c} k={frame.beat ? 1 : look.appear(frame.ms)} seed={seed + c.id} filled={scene.beats[frame.beat]!.place[c.id]?.length ?? 0} />)}
        {scene.items.map((item, i) => {
          const to = where(frame.beat, item.id), from = where(frame.beat - 1, item.id);
          const spot = to ?? from;
          if (!spot) return null;
          const on = presence(look, frame, (b) => !!where(b, item.id), i % 5);
          const k = look.move(frame.ms - (to && from && to.slot !== from.slot ? (i % 4) * 70 : 0));
          const a = (from ?? to)!.slot, b = spot.slot;
          const far = to && from && to.bin !== from.bin;
          return (
            <Tile key={item.id} look={look} tone={item.tone} label={item.label} max={18} k={on} seed={seed + item.id}
              x={lerp(a.x, b.x, k)} y={lerp(a.y, b.y, k) - (far ? Math.sin(Math.PI * clamp(k)) * 26 : 0)} w={lerp(a.w, b.w, clamp(k))} h={lerp(a.h, b.h, clamp(k))}
              hi={presence(look, frame, (n) => scene.beats[n]!.highlight.includes(item.id))} />
          );
        })}
      </g>
    </g>
  );
}

function BinShape({ look, bin, c, k, seed, filled, head: HEAD }: { head: number; look: Look; bin: Bin; c: Containers["containers"][number]; k: number; seed: string; filled: number }) {
  const { x, y, w, h } = bin.rect;
  const poster = look.id === "poster";
  const top = y + HEAD;
  const pts: Pt[][] = c.layout === "stack" ? [[[x, top], [x, y + h], [x + w, y + h], [x + w, top]]]
    : c.layout === "queue" ? [line(x, top, x + w, top), line(x, y + h, x + w, y + h)]
    : [outline("box", w, h - HEAD, poster ? 0 : 12).concat([[-w / 2, -(h - HEAD) / 2 + 12]]).map(([px, py]) => [px + x + w / 2, py + top + (h - HEAD) / 2] as Pt)];
  const end = c.layout === "stack" ? "top" : c.layout === "queue" ? "front" : "";
  const color = look.id === "notebook" ? look.tones.neutral.edge : look.rule;
  const free = bin.slots.slice(filled, c.capacity ?? 0);
  const endSlot = c.layout === "stack" ? bin.slots[Math.max(0, filled - 1)] : bin.slots[0];
  const face = look.label;
  const count = c.capacity ? `${filled}/${c.capacity}` : "";
  // The first slot sits at the left end, so the word goes there too.
  const hint = end === "front" && filled > 1 ? "front ↓" : "";
  const inset = hint ? measure(hint, 11, look.body) + 10 : 0;
  return (
    <g opacity={clamp(k * 1.5)}>
      <rect x={x} y={top} width={w} height={h - HEAD} fill={look.panel} opacity={look.id === "nightboard" ? 0.55 : look.id === "notebook" ? 0.6 : 1} rx={poster || c.layout !== "set" ? 0 : 12} />
      {!poster && pts.map((p, i) => <Wire key={i} look={look} pts={p} k={k} head={false} color={color} width={look.id === "notebook" ? 2.2 : 1.5} seed={seed + i} />)}
      {free.map((s, i) => <rect key={i} x={s.x - s.w / 2 + 2} y={s.y - s.h / 2 + 2} width={s.w - 4} height={s.h - 4} fill="none" stroke={look.rule} strokeWidth={1.2} strokeDasharray="3 5" opacity={poster ? 0.5 : 0.9} />)}
      {hint && <Txt x={x + (poster ? 0 : 2)} y={y + HEAD / 2} anchor="start" t={{ size: 11, lines: [hint] }} face={look.body} fill={look.muted} />}
      <Txt x={x + inset + (poster ? 0 : 2)} y={y + HEAD / 2 - 1} anchor="start" t={fit(c.label, { w: w - inset - measure(count, 11, look.body) - 10, h: HEAD, max: 15, face })} face={face} fill={look.ink} />
      {count && <Txt x={x + w} y={y + HEAD / 2} anchor="end" t={{ size: 11, lines: [count] }} face={look.body} fill={look.muted} />}
      {!filled && <Txt x={x + w / 2} y={top + (h - HEAD) / 2} t={{ size: 13, lines: ["empty"] }} face={look.body} fill={look.muted} />}
      {end === "top" && filled > 1 && endSlot && <path d={`M${x + w + 2} ${endSlot.y}l7 -5v10z`} fill={look.mark} />}
    </g>
  );
}
