import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ClaudeStorage, LABELS, LocalStorage, exportText, importText } from "../../src/player/storage.ts";
import type { StudyEvent } from "../../src/schema/index.ts";

const event = (id: string, at = "2026-03-01T10:00:00.000Z"): StudyEvent => ({ eventId: `event-no-${id}`, courseId: "c", bundleVersion: 1, at, deviceId: "device-1", kind: "reel-open", reelId: "r" });
const ids = (list: StudyEvent[]) => list.map((e) => e.eventId).sort();

let box: Map<string, string>;
beforeEach(() => {
  box = new Map();
  vi.stubGlobal("localStorage", { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k) });
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test("progress is kept on the device, also when two tabs write", async () => {
  const one = new LocalStorage("c"), two = new LocalStorage("c");
  await one.load(); await two.load();
  await one.append(event("1")); await two.append(event("2"));
  expect(ids(await new LocalStorage("c").load())).toEqual(["event-no-1", "event-no-2"]);
  expect(one.label).toBe(LABELS.device);
});

test("blocked storage is admitted, and the visit still works", async () => {
  const no = () => { throw new Error("denied"); };
  vi.stubGlobal("localStorage", { getItem: no, setItem: no, removeItem: no });
  const s = new LocalStorage("c");
  expect(await s.load()).toEqual([]);
  await s.append(event("1"));
  expect(s.label).toBe(LABELS.blocked);
  expect(ids(await s.load())).toEqual(["event-no-1"]);
});

/** A Claude artifact database with frozen snapshots and slow writes. */
function claude(seed: Record<string, unknown> = {}) {
  const docs = new Map(Object.entries(seed)), log = { writing: 0, most: 0, writes: 0 };
  const db = {
    collection: (path: string) => ({ get: async () => ({ docs: [...docs].filter(([k]) => k.startsWith(`${path}/`)).map(([k, v]) => ({ id: k.slice(path.length + 1), exists: true, data: () => Object.freeze(v) as never })) }) }),
    doc: (path: string) => ({
      set: async (data: object) => { log.writes++; log.most = Math.max(log.most, ++log.writing); await new Promise((r) => setTimeout(r, 3000)); docs.set(path, structuredClone(data)); log.writing--; },
      delete: async () => void docs.delete(path),
    }),
  };
  return { docs, log, use: async (name: string): Promise<unknown> => (name === "db" ? db : { id: async () => "u1" }) };
}

test("Claude storage merges other devices, writes one document a day and one at a time", async () => {
  const host = claude({ "data/users/u1/c-other-20260228": { course: "c", events: [event("old", "2026-02-28T09:00:00.000Z")] }, "data/users/u1/x-other-20260228": { course: "x", events: [event("foreign")] } });
  const s = new ClaudeStorage("c", host);
  expect(ids(await s.load())).toEqual(["event-no-old"]);
  expect(s.label).toBe(LABELS.device);
  for (const i of [1, 2, 3]) { await s.append(event(String(i))); await vi.advanceTimersByTimeAsync(1000); }
  expect(s.label).toBe(LABELS.device); // nothing has been confirmed yet
  await vi.advanceTimersByTimeAsync(20_000);
  expect(s.label).toBe(LABELS.synced);
  expect(host.log.most).toBe(1);
  const mine = [...host.docs.keys()].filter((k) => /c-.+-20260301$/.test(k));
  expect(mine).toHaveLength(1);
  expect(ids((host.docs.get(mine[0]!) as { events: StudyEvent[] }).events)).toEqual(["event-no-1", "event-no-2", "event-no-3"]);
  await s.erase();
  expect([...host.docs.keys()]).toEqual(["data/users/u1/x-other-20260228"]);
});

test("a silent database times out, and nothing is written that was not first read", async () => {
  const host = claude();
  const s = new ClaudeStorage("c", { use: () => new Promise(() => {}) });
  const loading = s.load();
  await vi.advanceTimersByTimeAsync(10_001);
  expect(await loading).toEqual([]);
  await s.append(event("1"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(host.log.writes).toBe(0);
  expect(s.label).toBe(LABELS.device);
  expect(ids(await new LocalStorage("c").load())).toEqual(["event-no-1"]);
});

test("export and import round trip, and reject what is not theirs", () => {
  const text = exportText("c", [event("1")]);
  expect(importText("c", text)).toEqual([event("1")]);
  expect(() => importText("c", "hello")).toThrow(/not a Skroll export/);
  expect(() => importText("other", text)).toThrow(/different course/);
  expect(importText("c", JSON.stringify({ skroll: 1, courseId: "c", events: [null, { kind: "reel-open" }, event("1")] }))).toHaveLength(1);
});
