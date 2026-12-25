import type { ReelDraft, Timeline } from "../schema/index.ts";
import { assemble } from "./assemble.ts";
import { kokoro } from "./kokoro.ts";

export { speakable } from "./speakable.ts";
export { estimateTimeline } from "./timeline.ts";

/** Throws when the model or ffmpeg is unavailable; the engine then falls back to captions only. */
export async function narrateReel(reel: ReelDraft, outFile: string): Promise<{ timeline: Timeline }> {
  return assemble(reel, outFile, await kokoro());
}
