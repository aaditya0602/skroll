/** Visual test page: draws chosen frames of chosen reels in chosen themes, side by side. Not part of the build. */
import { createRoot } from "react-dom/client";
import type { CourseBundle, Theme } from "../../src/schema/index.ts";
import { ReelStage } from "../../src/player/ReelStage.tsx";
import { loadFonts } from "../../src/player/fonts.ts";
import { lookFor } from "../../src/player/look.ts";
import { beatsOf } from "../../src/player/playback.ts";
import "../../src/player/player.css";

const q = new URLSearchParams(location.search);
const w = Number(q.get("w") ?? 390), h = Number(q.get("h") ?? 844);
const load = async (src: string): Promise<CourseBundle> => {
  if (src === "stress" || src === "demo") { const m = await import("./stress.ts"); return src === "demo" ? m.demoBundle() : m.stressBundle(); }
  return (await fetch(src)).json();
};
const bundle = await load(q.get("src") ?? "/course.json");
await loadFonts();
/** shots=reelId:scene:beat:progress:theme:way,... */
const every = () => bundle.reels.flatMap((r) => r.timeline.beatStarts.flatMap((beats, scene) => beats.map((_, beat) => [r.id, `${scene}`, `${beat}`, "1", q.get("theme") ?? r.theme, "0"])));
const shots = q.get("shots") === "all" ? every() : (q.get("shots") ?? "").split(",").filter(Boolean).map((s) => s.split(":"));
createRoot(document.getElementById("root")!).render(shots.map(([reelId, scene, beat, p, theme, way], i) => {
  const reel = bundle.reels.find((r) => r.id === reelId)!;
  const all = beatsOf(reel.timeline).filter((b) => b.scene === Number(scene));
  const b = beat === "last" ? all.at(-1)! : all[Number(beat)]!;
  return <div key={i} className="shot" data-shot={`${reelId}:${scene}:${beat}:${theme}`} data-kind={reel.scenes[Number(scene)]!.kind} style={{ position: "relative", flex: "none", width: w, height: h, overflow: "hidden" }}><ReelStage reel={reel} t={b.start + (b.end - b.start) * Number(p) - (p === "1" ? 1 : 0)} look={lookFor(theme as Theme, Number(way ?? 0))} w={w} h={h} captionScale={Number(q.get("caps") ?? 1)} /></div>;
}));
document.body.dataset.ready = "1";
