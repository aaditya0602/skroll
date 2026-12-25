import { useRef, useState } from "react";
import type { Sim } from "../../schema/index.ts";
import { type Block, type Policy, allocate, freeBytes, largestHole, pickBlock, release } from "./logic.ts";
import { Goals, Say } from "./ui.tsx";

const other: Record<Policy, Policy> = { "first-fit": "best-fit", "best-fit": "first-fit" };
const name: Record<Policy, string> = { "first-fit": "First fit", "best-fit": "Best fit" };

export function HeapSim({ sim }: { sim: Extract<Sim, { engine: "free-list" }> }) {
  const empty = (): Block[] => [{ id: 0, at: 0, size: sim.heapSize, used: false }];
  const unit = Math.max(4, Math.round(sim.heapSize / 8 / 4) * 4);
  const sizes = [unit / 2, unit, unit * 1.5, unit * 2, unit * 3].map(Math.round);
  const next = useRef(1);
  const [heap, setHeap] = useState(empty);
  const [policy, setPolicy] = useState(sim.policy);
  const [last, setLast] = useState<number>();
  const [did, setDid] = useState({ merge: false, frag: false, compare: false });
  const [say, setSay] = useState<{ text: string; bad?: boolean }>({ text: "Ask for some bytes. Tap a block in use to free it." });

  const malloc = (size: number) => {
    const hole = pickBlock(heap, size, policy), after = allocate(heap, size, policy, next.current);
    if (!after || !hole) {
      const free = freeBytes(heap);
      if (free >= size) setDid((d) => ({ ...d, frag: true }));
      setSay({ bad: true, text: free >= size ? `No hole for ${size} bytes, although ${free} are free. The largest single hole is ${largestHole(heap)}. That is external fragmentation.` : `Only ${free} bytes are free, so ${size} cannot fit. Free something first.` });
      return;
    }
    const rival = pickBlock(heap, size, other[policy]);
    if (rival !== hole) setDid((d) => ({ ...d, compare: true }));
    setHeap(after);
    setLast(next.current);
    next.current += 2;
    setSay({ text: `${name[policy]} chose the ${hole.size} byte hole at ${hole.at}${hole.size > size ? ` and split off ${hole.size - size} bytes` : ", an exact fit"}.${rival !== hole ? ` ${name[other[policy]]} would have used the ${rival!.size} byte hole at ${rival!.at}.` : ""}` });
  };
  const free = (b: Block) => {
    const after = release(heap, b.id), hole = after.find((x) => !x.used && x.at <= b.at && x.at + x.size >= b.at + b.size)!;
    const merged = hole.size > b.size;
    if (merged) setDid((d) => ({ ...d, merge: true }));
    setHeap(after);
    setLast(undefined);
    setSay({ text: merged ? `Freed ${b.size} bytes. It joined its free neighbour, so the hole is now ${hole.size} bytes.` : `Freed ${b.size} bytes at ${b.at}. Both neighbours are in use, so it stays a separate hole.` });
  };

  return (
    <>
      <div className="seg" role="radiogroup" aria-label="Policy">{(["first-fit", "best-fit"] as const).map((p) => <button key={p} role="radio" aria-checked={p === policy} className={p === policy ? "on" : ""} onClick={() => setPolicy(p)}>{name[p]}</button>)}</div>
      <div className="heap" role="group" aria-label={`Heap of ${sim.heapSize} bytes`}>
        {heap.map((b) => {
          const style = { flexGrow: b.size, flexBasis: 0 };
          return b.used
            ? <button key={b.id} style={style} className={`used${b.id === last ? " fresh" : ""}`} onClick={() => free(b)} aria-label={`Block of ${b.size} bytes at ${b.at}. Free it`}><b>{b.size}</b></button>
            : <span key={b.id} style={style} className="hole"><b>{b.size}</b></span>;
        })}
      </div>
      <div className="line small"><span>0</span><span>{freeBytes(heap)} bytes free, largest hole {largestHole(heap)}</span><span>{sim.heapSize}</span></div>
      <p className="label">malloc</p>
      <div className="row wrap">{sizes.map((s) => <button key={s} className="btn quiet" onClick={() => malloc(s)}>{s}</button>)}<button className="btn quiet" onClick={() => { setHeap(empty()); setLast(undefined); setSay({ text: "The heap is empty again." }); }}>Clear heap</button></div>
      <Say tone={say.bad ? "bad" : undefined}>{say.text}</Say>
      <Goals goals={[[did.merge, "Free a block next to a hole and see them join"], [did.compare, "Find a request where the two policies disagree"], [did.frag, "Make a request fail with enough bytes free"]]} />
      <p className="hint">Block headers are left out to keep the numbers simple.</p>
    </>
  );
}
