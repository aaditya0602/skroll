import { useLayoutEffect, useRef, useState } from "react";
import type { SceneOf } from "../../schema/index.ts";
import { clamp, lerp } from "../geometry.ts";
import { type SceneProps, presence } from "./kit.tsx";

/** Steps stack down the page. The MathML comes from our own build step, so it is the one trusted markup. */
export function EquationScene({ scene, frame, look, w, h, mathml }: SceneProps<SceneOf<"equation">> & { mathml?: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const n = scene.beats.length;
  // Steps are centred when they all fit. A longer derivation scrolls to keep the current step in view.
  const [shift, setShift] = useState<number[]>([]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // Largest type at which every step fits, so later steps never push earlier ones around.
    // Offsets ignore transforms, so steps still waiting to appear count at full size.
    const steps = [...el.children] as HTMLElement[], ends = () => steps.map((c) => c.offsetTop + c.offsetHeight);
    for (let size = 30; size >= 16; size--) {
      el.style.fontSize = `${size}px`;
      const wide = [...el.querySelectorAll<HTMLElement>(".eq-math")].some((m) => (m.firstElementChild as HTMLElement).offsetWidth > m.clientWidth + 1);
      if (!wide && ends().at(-1)! <= h) break;
    }
    const bottoms = ends(), all = bottoms.at(-1)!;
    setShift(bottoms.map((bottom) => (all <= h ? (h - all) / 2 : Math.min(0, h - bottom - 6))));
  }, [scene, w, h, look, mathml]);
  const y = lerp(shift[frame.beat - 1] ?? shift[0] ?? 0, shift[frame.beat] ?? 0, clamp(look.move(frame.ms)));
  const scrolls = shift.some((s) => s !== shift[0]);
  return (
    <div ref={box} className={`eq eq-${look.id}`} role="group" aria-label={scene.alt} style={{ width: w, height: h, gap: n > 5 ? 4 : 10, overflow: scrolls ? "clip" : undefined }}>
      {scene.beats.map((b, i) => {
        const k = presence(look, frame, (x) => x >= i, 1), current = i === frame.beat;
        const html = mathml?.[i];
        return (
          <div key={i} className={`eq-step${current ? " now" : ""}`} aria-hidden={i > frame.beat}
            style={{ opacity: clamp(k) * (current || look.id !== "poster" ? 1 : 0.86), transform: look.id === "poster" ? `translateY(${y}px) scale(${Math.max(0.01, k)})` : `translateY(${y + (1 - k) * 10}px)`, visibility: k > 0 ? "visible" : "hidden" }}>
            <div className="eq-math">{html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <code>{b.latex}</code>}</div>
            {b.note && <p>{b.note}</p>}
          </div>
        );
      })}
    </div>
  );
}
