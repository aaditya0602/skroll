/** The rules behind the simulations, kept apart from the drawing so they can be tested. */
import type { Sim } from "../../schema/index.ts";

type Of<E extends Sim["engine"]> = Extract<Sim, { engine: E }>;

// ---------------------------------------------------------------- paging
export function translate(sim: Of<"address-translation">, va: number) {
  const vpn = va >> sim.pageBits, offset = va & ((1 << sim.pageBits) - 1);
  const entry = sim.pageTable.find((e) => e.vpn === vpn);
  return { vpn, offset, entry, pa: entry?.valid ? (entry.pfn << sim.pageBits) | offset : null };
}
export const hex = (n: number, bits: number) => `0x${n.toString(16).toUpperCase().padStart(Math.ceil(bits / 4), "0")}`;

// ---------------------------------------------------------------- heap
export interface Block { id: number; at: number; size: number; used: boolean }
export type Policy = Of<"free-list">["policy"];

export function pickBlock(heap: Block[], size: number, policy: Policy): Block | undefined {
  const fits = heap.filter((b) => !b.used && b.size >= size);
  return policy === "first-fit" ? fits[0] : fits.reduce<Block | undefined>((best, b) => (!best || b.size < best.size ? b : best), undefined);
}
export function allocate(heap: Block[], size: number, policy: Policy, id: number): Block[] | null {
  const hole = pickBlock(heap, size, policy);
  if (!hole) return null;
  return heap.flatMap((b) => (b !== hole ? [b] : [{ id, at: b.at, size, used: true }, ...(b.size > size ? [{ id: id + 1, at: b.at + size, size: b.size - size, used: false }] : [])]));
}
/** Frees a block and merges it with free neighbours. */
export function release(heap: Block[], id: number): Block[] {
  const out: Block[] = [];
  for (const b of heap.map((x) => (x.id === id ? { ...x, used: false } : x))) {
    const last = out.at(-1);
    if (last && !last.used && !b.used) out[out.length - 1] = { ...last, size: last.size + b.size };
    else out.push(b);
  }
  return out;
}
export const freeBytes = (heap: Block[]) => heap.reduce((s, b) => s + (b.used ? 0 : b.size), 0);
export const largestHole = (heap: Block[]) => Math.max(0, ...heap.filter((b) => !b.used).map((b) => b.size));

// ---------------------------------------------------------------- threads
export type Op = "lock" | "load" | "add" | "store" | "unlock";
export interface Threads { counter: number; owner: number | null; threads: { pc: number; reg: number | null; stale: boolean }[]; log: string[]; lost: number }

export const program = (increments: number, locked: boolean): Op[] => Array.from({ length: increments }, (): Op[] => (locked ? ["lock", "load", "add", "store", "unlock"] : ["load", "add", "store"])).flat();
export const newThreads = (n: number): Threads => ({ counter: 0, owner: null, threads: Array.from({ length: n }, () => ({ pc: 0, reg: null, stale: false })), log: [], lost: 0 });

export function stepThread(s: Threads, t: number, ops: Op[]): Threads {
  const me = s.threads[t]!, op = ops[me.pc], name = `Thread ${t + 1}`;
  if (!op) return s;
  if (op === "lock" && s.owner !== null) return { ...s, log: [...s.log, `${name} finds the lock taken by thread ${s.owner + 1}, so it waits.`] };
  let { counter, owner, lost } = s, reg = me.reg, stale = me.stale, text = "";
  let threads = s.threads;
  if (op === "lock") { owner = t; text = `${name} takes the lock.`; }
  if (op === "unlock") { owner = null; text = `${name} releases the lock.`; }
  if (op === "load") { reg = counter; stale = false; text = `${name} loads ${counter} into its register.`; }
  if (op === "add") { reg = reg! + 1; text = `${name} adds one in its register. The counter is still ${counter}.`; }
  if (op === "store") {
    text = stale ? `${name} stores ${reg}, which it worked out from an old value. An update is lost.` : `${name} stores ${reg}.`;
    if (stale) lost++;
    counter = reg!;
    // Everyone who loaded before this store now holds an old value.
    threads = threads.map((o, i) => (i !== t && (ops[o.pc] === "add" || ops[o.pc] === "store") ? { ...o, stale: true } : o));
    stale = false;
  }
  threads = threads.map((o, i) => (i === t ? { pc: me.pc + 1, reg, stale } : o));
  return { counter, owner, threads, lost, log: [...s.log, text] };
}

// ---------------------------------------------------------------- search and descent
export const middle = (lo: number, hi: number) => Math.floor((lo + hi) / 2);
/** f(w) = w^2, so the gradient is 2w. */
export const descend = (w: number, rate: number) => w - rate * 2 * w;
