/** Local Kokoro-82M. Loaded once per process; works offline after the first download. */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Synth } from "./assemble.ts";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";

async function load() {
  const [{ env }, { KokoroTTS }] = await Promise.all([import("@huggingface/transformers"), import("kokoro-js")]);
  const cacheDir = resolve(process.env.SKROLL_HOME || join(homedir(), ".skroll"), "models");
  env.cacheDir = cacheDir;
  if (!existsSync(join(cacheDir, MODEL, "onnx", "model_quantized.onnx"))) {
    // stderr: stdout carries the MCP protocol
    console.error(`Skroll: downloading the voice model ${MODEL} (about 92 MB, one time) to ${cacheDir}`);
  }
  return KokoroTTS.from_pretrained(MODEL, { dtype: "q8", device: "cpu" });
}

let model: ReturnType<typeof load> | undefined;

export const kokoro = async (voice = process.env.SKROLL_VOICE || "af_heart"): Promise<Synth> => {
  model ??= load();
  const tts = await model.catch((e: unknown) => {
    model = undefined;
    throw new Error(`Voice model ${MODEL} is unavailable (first use needs a network connection; if a download was interrupted, delete the models folder under SKROLL_HOME or ~/.skroll): ${e instanceof Error ? e.message : e}`);
  });
  // Checked here because kokoro-js prints a table to stdout for an unknown voice.
  if (!Object.hasOwn(tts.voices, voice)) throw new Error(`Unknown voice "${voice}". Available: ${Object.keys(tts.voices).join(", ")}`);
  return async (text) => {
    const out = await tts.generate(text, { voice: voice as "af_heart" });
    return { audio: out.audio, sampleRate: out.sampling_rate };
  };
};
