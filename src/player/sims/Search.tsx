import { useMemo, useState } from "react";
import type { Sim } from "../../schema/index.ts";
import { middle } from "./logic.ts";
import { Goals, Say } from "./ui.tsx";

export function SearchSim({ sim }: { sim: Extract<Sim, { engine: "binary-search" }> }) {
  const values = useMemo(() => [...sim.values].sort((a, b) => a - b), [sim]);
  const absent = useMemo(() => { for (let v = values[Math.floor(values.length / 2)]! + 1; ; v++) if (!values.includes(v)) return v; }, [values]);
  const targets = [...new Set([values.at(-2)!, values[0]!, values[Math.floor(values.length / 3)]!, absent])];
  const [target, setTarget] = useState(targets[0]!);
  const [s, setS] = useState({ lo: 0, hi: values.length - 1, looks: 0, slips: 0, found: -1, over: false });
  const [say, setSay] = useState<{ text: string; tone?: "good" | "bad" }>({ text: `Find ${targets[0]}. Tap the element binary search looks at first.` });
  const [did, setDid] = useState({ found: false, absent: false, clean: false });
  const reset = (t: number) => { setTarget(t); setS({ lo: 0, hi: values.length - 1, looks: 0, slips: 0, found: -1, over: false }); setSay({ text: `Find ${t}. Tap the element binary search looks at first.` }); };

  const look = (i: number) => {
    const mid = middle(s.lo, s.hi), v = values[mid]!;
    if (i !== mid) {
      setS({ ...s, slips: s.slips + 1 });
      setSay({ tone: "bad", text: i < s.lo || i > s.hi ? `Index ${i} is already ruled out. Only ${s.lo} to ${s.hi} is left.` : `The middle of ${s.lo} and ${s.hi} is (${s.lo} + ${s.hi}) / 2, rounded down. Try again.` });
      return;
    }
    const looks = s.looks + 1;
    if (v === target) {
      setS({ ...s, looks, found: mid, over: true });
      setDid((d) => ({ ...d, found: true, clean: d.clean || s.slips === 0 }));
      setSay({ tone: "good", text: `Found ${target} in ${looks} ${looks === 1 ? "look" : "looks"}. Going one by one from the left takes ${mid + 1}.` });
      return;
    }
    const lo = v < target ? mid + 1 : s.lo, hi = v < target ? s.hi : mid - 1;
    if (lo > hi) {
      setS({ ...s, looks, lo, hi, over: true });
      setDid((d) => ({ ...d, absent: true, clean: d.clean || s.slips === 0 }));
      setSay({ tone: "good", text: `${v} is too ${v < target ? "small" : "big"}, and nothing is left between low and high. ${target} is not in the list. That took ${looks} looks.` });
      return;
    }
    setS({ ...s, looks, lo, hi });
    setSay({ text: `${v} is too ${v < target ? "small" : "big"}, so ${v < target ? `low moves to ${lo}` : `high moves to ${hi}`}. ${hi - lo + 1} left. Where next?` });
  };

  return (
    <>
      <p className="label">Look for</p>
      <div className="row wrap" role="radiogroup" aria-label="Target">{targets.map((t) => <button key={t} role="radio" aria-checked={t === target} className={`btn quiet${t === target ? " on" : ""}`} onClick={() => reset(t)}>{t}</button>)}</div>
      <div className="cells">
        {values.map((v, i) => {
          const out = i < s.lo || i > s.hi, marks = s.over ? (i === s.found ? "found" : "") : [i === s.lo && "low", i === s.hi && "high"].filter(Boolean).join(" ");
          return <button key={i} className={`${out ? "out" : ""}${i === s.found ? " found" : ""}`} disabled={s.over} onClick={() => look(i)} aria-label={`Index ${i}, value ${v}${out ? ", ruled out" : ""}${marks ? `, ${marks}` : ""}`}><b>{v}</b><small>{i}</small><em>{marks}</em></button>;
        })}
      </div>
      <Say tone={say.tone}>{say.text}</Say>
      {s.over && <button className="btn" onClick={() => reset(targets[(targets.indexOf(target) + 1) % targets.length]!)}>Search for another</button>}
      <Goals goals={[[did.found, "Find a value"], [did.absent, `Search for ${absent}, which is not there`], [did.clean, "Finish without a wrong tap"]]} />
    </>
  );
}
