import { useState } from "react";
import type { Sim } from "../../schema/index.ts";
import { descend } from "./logic.ts";
import { Goals, Say } from "./ui.tsx";

const W = 320, H = 190, RANGE = 4.4, TOP = 18;
const X = (w: number) => 16 + ((w + RANGE) / (2 * RANGE)) * (W - 32);
const Y = (f: number) => H - 26 - (Math.min(f, TOP) / TOP) * (H - 40);
const show = (n: number) => (Math.abs(n) >= 1000 ? n.toExponential(1) : Math.abs(n) < 0.005 && n !== 0 ? n.toExponential(1) : String(Math.round(n * 100) / 100));

export function DescentSim({ sim }: { sim: Extract<Sim, { engine: "gradient-descent" }> }) {
  // At exactly zero the slope is zero and nothing would ever move.
  const start = Math.abs(sim.start) < 0.05 ? 3 : sim.start;
  const [rate, setRate] = useState(sim.rate);
  const [path, setPath] = useState([start]);
  const [did, setDid] = useState({ bottom: false, bounce: false, blow: false });
  const w = path.at(-1)!, prev = path.at(-2), factor = 1 - 2 * rate;
  const gone = Math.abs(w) > 1e4;

  const step = () => {
    const next = descend(w, rate);
    setPath([...path, next]);
    setDid((d) => ({ bottom: d.bottom || Math.abs(next) < 0.05, bounce: d.bounce || (next * w < 0 && Math.abs(next) < Math.abs(w)), blow: d.blow || Math.abs(next) > Math.abs(w) + 1e-9 }));
  };
  const restart = (r = rate) => { setRate(r); setPath([start]); };
  const told = prev === undefined
    ? `At w = ${show(w)} the slope is ${show(2 * w)}. The next step moves w by ${show(-rate * 2 * w)}.`
    : `w went from ${show(prev)} to ${show(w)}. ${Math.abs(w) > Math.abs(prev) + 1e-9 ? "It overshot so far that the loss went up. This will not come back." : Math.abs(Math.abs(w) - Math.abs(prev)) < 1e-9 ? "It jumps between the same two points forever." : prev * w < 0 ? "It jumped over the bottom, but it still ends closer." : Math.abs(w) < 0.05 ? "That is as good as the bottom. The slope is nearly flat, so steps are tiny now." : "Downhill, and the slope is flatter here, so the next step is shorter."}`;

  return (
    <>
      <svg className="curve" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Curve of w squared. w is ${show(w)}, loss is ${show(w * w)}, after ${path.length - 1} steps.`}>
        <path d={`M16 ${H - 26}H${W - 16}`} className="axis" />
        {[-4, -2, 0, 2, 4].map((t) => <text key={t} x={X(t)} y={H - 10} textAnchor="middle">{t}</text>)}
        <path className="loss" d={Array.from({ length: 81 }, (_, i) => { const x = -RANGE + (i / 80) * 2 * RANGE; return x * x > TOP ? "" : `${x * x <= TOP && (i === 0 || (-RANGE + ((i - 1) / 80) * 2 * RANGE) ** 2 > TOP) ? "M" : "L"}${X(x).toFixed(1)} ${Y(x * x).toFixed(1)}`; }).join("")} />
        {path.slice(-9).map((p, i, all) => i > 0 && Math.abs(p) <= RANGE && Math.abs(all[i - 1]!) <= RANGE && <path key={i} className="hop" d={`M${X(all[i - 1]!)} ${Y(all[i - 1]! ** 2)}L${X(p)} ${Y(p * p)}`} />)}
        {path.slice(-9, -1).map((p, i) => Math.abs(p) <= RANGE && <circle key={i} className="old" cx={X(p)} cy={Y(p * p)} r={4} />)}
        {Math.abs(w) <= RANGE ? <circle className="here" cx={X(w)} cy={Y(w * w)} r={8} /> : <text className="lost" x={W / 2} y={30} textAnchor="middle">w has left the chart</text>}
      </svg>
      <div className="line"><span>w = <code>{show(w)}</code></span><span>loss = <code>{show(w * w)}</code></span><span>step {path.length - 1}</span></div>
      <label className="field">Learning rate: {rate.toFixed(2)}<input type="range" min={0.01} max={1.2} step={0.01} value={rate} onChange={(e) => restart(Number(e.target.value))} /></label>
      <div className="row"><button className="btn" onClick={step} disabled={gone}>Take a step</button><button className="btn quiet" onClick={() => restart()}>Start over</button></div>
      <Say tone={prev !== undefined && Math.abs(w) > Math.abs(prev) + 1e-9 ? "bad" : Math.abs(w) < 0.05 ? "good" : undefined}>{told}</Say>
      <p className="hint">Each step multiplies w by 1 - 2 × {rate.toFixed(2)} = {show(factor)}. {Math.abs(factor) < 1 ? "That is between -1 and 1, so w shrinks toward 0." : Math.abs(factor) === 1 ? "The size never changes." : "Its size is above 1, so w grows every time."}</p>
      <Goals goals={[[did.bottom, "Reach the bottom"], [did.bounce, "Jump over the bottom and still get closer"], [did.blow, "Choose a rate that makes the loss grow"]]} />
    </>
  );
}
