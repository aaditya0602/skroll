import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { ReelDraft } from "../../src/schema/index.ts";
import { assemble, type Synth } from "../../src/voice/assemble.ts";
import { estimateTimeline, narrateReel } from "../../src/voice/index.ts";

/** Only the fields narration reads. */
const reelOf = (...scenes: string[][]) =>
  ({ scenes: scenes.map((says) => ({ kind: "hook", beats: says.map((say) => ({ say })) })) }) as unknown as ReelDraft;

const dir = mkdtempSync(join(tmpdir(), "skroll-voice-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const probe = (file: string) =>
  1000 * Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString());
const decodedMs = (file: string) =>
  execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "s16le", "-"], { maxBuffer: 1 << 26 }).length / 2 / 24;

const RATE = 24000;
/** A tone of `ms` milliseconds, one per beat, padded with silence like a real model. */
function fake(ms: number[], padMs = 0): Synth {
  let i = 0;
  return async () => {
    const pad = (padMs * RATE) / 1000;
    const n = (ms[i++]! * RATE) / 1000;
    const audio = new Float32Array(n + 2 * pad);
    for (let k = 0; k < n; k++) audio[pad + k] = 0.3 * Math.cos((2 * Math.PI * 220 * k) / RATE);
    return { audio, sampleRate: RATE };
  };
}

describe("estimateTimeline", () => {
  it("applies reading speed, the minimum and the pauses", () => {
    const t = estimateTimeline(reelOf(["a".repeat(42), "Hi."], ["Bye."]));
    expect(t).toEqual({ beatStarts: [[0, 3250], [5550]], totalMs: 7950 });
  });

  it("is monotonic and matches the reel shape", () => {
    const t = estimateTimeline(reelOf(["one", "two"], ["three"], ["four", "five", "six"]));
    expect(t.beatStarts.map((s) => s.length)).toEqual([2, 1, 3]);
    const all = [...t.beatStarts.flat(), t.totalMs];
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("assemble", () => {
  it("derives beat starts from sample counts and writes a matching MP3", async () => {
    const out = join(dir, "a.mp3");
    const { timeline } = await assemble(reelOf(["a", "b"], ["c"]), out, fake([1000, 2000, 1500]));
    expect(timeline).toEqual({ beatStarts: [[0, 1250], [3750]], totalMs: 5850 });
    expect(Math.abs(probe(out) - timeline.totalMs)).toBeLessThan(60);
    // loudnorm must not change the length
    expect(Math.abs(decodedMs(out) - timeline.totalMs)).toBeLessThan(2);
    expect(statSync(out).size).toBeGreaterThan(20_000);
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("trims model silence so a beat starts at its speech", async () => {
    const { timeline } = await assemble(reelOf(["a", "b"], ["c"]), join(dir, "b.mp3"), fake([1000, 1000, 1000], 300));
    // 1000 ms of tone plus a 10 ms margin each side
    expect(timeline).toEqual({ beatStarts: [[0, 1270], [2790]], totalMs: 4410 });
  });

  it("keeps the length of a very short reel", async () => {
    const out = join(dir, "c.mp3");
    const { timeline } = await assemble(reelOf(["a"], ["b"]), out, fake([200, 200]));
    expect(Math.abs(decodedMs(out) - timeline.totalMs)).toBeLessThan(2);
    expect(Math.abs(probe(out) - timeline.totalMs)).toBeLessThan(60);
  });
});

describe.runIf(process.env.SKROLL_VOICE_TEST === "1")("real model", () => {
  it("narrates a reel", async () => {
    const out = join(dir, "real.mp3");
    const reel = reelOf(["`fork()` creates a child process.", "The parent gets the child's PID."], ["A SIGCHLD arrives when it exits."]);
    const { timeline } = await narrateReel(reel, out);
    expect(Math.abs(probe(out) - timeline.totalMs)).toBeLessThan(60);
  }, 300_000);
});
