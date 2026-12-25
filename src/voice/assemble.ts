/** Beat clips -> one loudness-normalised mono MP3 plus exact beat starts. */
import { spawn } from "node:child_process";
import { rename, rm } from "node:fs/promises";
import type { ReelDraft, Timeline } from "../schema/index.ts";
import { speakable } from "./speakable.ts";
import { layout, toTimeline } from "./timeline.ts";

export type Synth = (text: string) => Promise<{ audio: Float32Array; sampleRate: number }>;

const SILENCE = 0.005; // about -46 dBFS
const MARGIN_S = 0.01;

/** Cut the model's leading and trailing silence so a beat starts when its speech starts. */
function trim(audio: Float32Array, sampleRate: number): Float32Array {
  let first = 0;
  let end = audio.length;
  while (first < end && Math.abs(audio[first]!) < SILENCE) first++;
  while (end > first && Math.abs(audio[end - 1]!) < SILENCE) end--;
  const margin = Math.round(MARGIN_S * sampleRate);
  return audio.subarray(Math.max(0, first - margin), Math.min(audio.length, end + margin));
}

function encodeMp3(pcm: Float32Array, sampleRate: number, outFile: string): Promise<void> {
  const args = [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "f32le", "-ar", String(sampleRate), "-ac", "1", "-i", "pipe:0",
    // loudnorm works at 192 kHz internally; resample back.
    "-af", `loudnorm=I=-16:TP=-1.5:LRA=11,aresample=${sampleRate}`,
    "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k", "-f", "mp3", outFile,
  ];
  return new Promise((resolve, reject) => {
    const ff = spawn("ffmpeg", args, { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    let err = "";
    ff.stderr.on("data", (d) => (err += d));
    ff.on("error", (e) => reject(new Error(`ffmpeg could not be started (is it installed and on PATH?): ${e.message}`)));
    ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (exit ${code}): ${err.trim()}`))));
    ff.stdin.on("error", () => {}); // an early ffmpeg exit is reported by "close"
    ff.stdin.end(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
  });
}

export async function assemble(reel: ReelDraft, outFile: string, synth: Synth): Promise<{ timeline: Timeline }> {
  let sampleRate = 0;
  const clips: Float32Array[][] = [];
  for (const scene of reel.scenes) {
    const row: Float32Array[] = [];
    for (const beat of scene.beats) {
      const out = await synth(speakable(beat.say));
      sampleRate = out.sampleRate;
      row.push(trim(out.audio, sampleRate));
    }
    clips.push(row);
  }

  const plan = layout(clips.map((row) => row.map((c) => c.length)), sampleRate);
  const pcm = new Float32Array(plan.total);
  clips.forEach((row, s) => row.forEach((clip, b) => pcm.set(clip, plan.starts[s]![b]!)));

  const tmp = `${outFile}.${process.pid}.tmp`;
  try {
    await encodeMp3(pcm, sampleRate, tmp);
    await rename(tmp, outFile);
  } finally {
    await rm(tmp, { force: true });
  }
  return { timeline: toTimeline(plan, sampleRate) };
}
