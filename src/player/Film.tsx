/** The page at #film=<reelId>: one lesson without any controls, drawn at whatever time it is told. Used to make video files. */
import { flushSync } from "react-dom";
import type { Root } from "react-dom/client";
import { reelLook } from "./app-state.ts";
import { loadFonts } from "./fonts.ts";
import { ReelStage } from "./ReelStage.tsx";
import { openSource } from "./source.ts";

declare global { interface Window { skrollFrame?: (ms: number) => string } }

export async function film(root: Root, reelId: string) {
  const [{ bundle }] = await Promise.all([openSource(), loadFonts()]);
  const reel = bundle.reels.find((r) => r.id === reelId);
  if (!reel) return;
  /** Returns the markup, so the caller can tell when nothing changed. */
  window.skrollFrame = (t) => {
    flushSync(() => root.render(<ReelStage reel={reel} t={t} look={reelLook(bundle, reelId)} w={innerWidth} h={innerHeight} />));
    return document.querySelector(".stage")!.outerHTML;
  };
}
