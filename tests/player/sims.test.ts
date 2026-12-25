import { expect, test } from "vitest";
import { type Block, allocate, descend, freeBytes, largestHole, middle, newThreads, pickBlock, program, release, stepThread, translate } from "../../src/player/sims/logic.ts";

test("address translation swaps the page number and keeps the offset", () => {
  const sim = { engine: "address-translation", pageBits: 6, pageTable: [{ vpn: 0, pfn: 3, valid: true }, { vpn: 3, pfn: 1, valid: false }] } as Parameters<typeof translate>[0];
  expect(translate(sim, 33)).toMatchObject({ vpn: 0, offset: 33, pa: 3 * 64 + 33 });
  expect(translate(sim, 3 * 64).pa).toBeNull();
  expect(translate(sim, 5 * 64).entry).toBeUndefined();
});

test("the heap splits, merges and tells the policies apart", () => {
  const heap: Block[] = [{ id: 1, at: 0, size: 64, used: false }, { id: 2, at: 64, size: 16, used: true }, { id: 3, at: 80, size: 32, used: false }];
  expect(pickBlock(heap, 24, "first-fit")!.id).toBe(1);
  expect(pickBlock(heap, 24, "best-fit")!.id).toBe(3);
  const after = allocate(heap, 24, "best-fit", 10)!;
  expect(after.map((b) => [b.at, b.size, b.used])).toEqual([[0, 64, false], [64, 16, true], [80, 24, true], [104, 8, false]]);
  expect(allocate(heap, 80, "first-fit", 10)).toBeNull();
  expect([freeBytes(heap), largestHole(heap)]).toEqual([96, 64]);
  expect(release(heap, 2)).toEqual([{ id: 1, at: 0, size: 112, used: false }]);
});

test("without a lock some order loses an update; with one no order can", () => {
  const run = (locked: boolean, order: number[]) => {
    const ops = program(1, locked);
    let s = newThreads(2);
    for (const t of order) s = stepThread(s, t, ops);
    while (s.threads.some((t) => t.pc < ops.length)) for (const t of [0, 1]) s = stepThread(s, t, ops);
    return s;
  };
  expect(run(false, [0, 1])).toMatchObject({ counter: 1, lost: 1 });
  expect(run(false, [0, 0, 0])).toMatchObject({ counter: 2, lost: 0 });
  for (let bits = 0; bits < 1024; bits++) expect(run(true, Array.from({ length: 10 }, (_, i) => (bits >> i) & 1)).counter).toBe(2);
});

test("search and descent follow the textbook", () => {
  expect(middle(5, 9)).toBe(7);
  expect(descend(3, 0.1)).toBeCloseTo(2.4);
  expect(Math.abs(descend(1, 1.1))).toBeGreaterThan(1);
});
