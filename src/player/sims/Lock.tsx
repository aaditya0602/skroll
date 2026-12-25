import { useState } from "react";
import type { Sim } from "../../schema/index.ts";
import { type Op, newThreads, program, stepThread } from "./logic.ts";
import { Goals, Say } from "./ui.tsx";

const CODE: Record<Op, string> = { lock: "lock(m)", load: "load r", add: "add r, 1", store: "store r", unlock: "unlock(m)" };

export function LockSim({ sim }: { sim: Extract<Sim, { engine: "lock-interleaving" }> }) {
  const [locked, setLocked] = useState(false);
  const [state, setState] = useState(() => newThreads(sim.threads));
  const [did, setDid] = useState({ lost: false, waited: false, safe: false });
  const ops = program(sim.increments, locked);
  const expected = sim.threads * sim.increments;
  const over = state.threads.every((t) => t.pc >= ops.length);

  const step = (t: number) => {
    const next = stepThread(state, t, ops);
    setState(next);
    const finished = next.threads.every((x) => x.pc >= ops.length);
    setDid((d) => ({ lost: d.lost || next.lost > 0, waited: d.waited || (ops[state.threads[t]!.pc] === "lock" && state.owner !== null), safe: d.safe || (finished && locked && next.counter === expected) }));
  };
  const restart = (lock: boolean) => { setLocked(lock); setState(newThreads(sim.threads)); };

  return (
    <>
      <div className="seg" role="radiogroup" aria-label="Locking">{[false, true].map((l) => <button key={String(l)} role="radio" aria-checked={l === locked} className={l === locked ? "on" : ""} onClick={() => restart(l)}>{l ? "With a lock" : "No lock"}</button>)}</div>
      <div className="line"><b>counter</b><code className="huge">{state.counter}</code><span>should end at {expected}</span></div>
      <div className="threads" style={{ gridTemplateColumns: `repeat(${sim.threads}, minmax(0, 1fr))` }}>
        {state.threads.map((t, i) => {
          const waits = ops[t.pc] === "lock" && state.owner !== null, per = ops.length / sim.increments, round = Math.min(sim.increments - 1, Math.floor(t.pc / per));
          return (
            <div key={i} className="thread">
              <h3>Thread {i + 1}</h3>
              <div className={`reg${t.stale ? " stale" : ""}`}>r = {t.reg ?? "?"}{t.stale && <span> old value</span>}</div>
              <ol>{ops.slice(round * per, (round + 1) * per).map((op, n) => { const at = round * per + n; return <li key={n} className={at === t.pc ? "now" : at < t.pc ? "past" : ""}>{CODE[op]}</li>; })}</ol>
              <button className="btn" disabled={t.pc >= ops.length} onClick={() => step(i)}>{t.pc >= ops.length ? "Finished" : waits ? "Try lock" : `Step ${i + 1}`}</button>
              {sim.increments > 1 && <small>Increment {round + 1} of {sim.increments}</small>}
            </div>
          );
        })}
      </div>
      <Say tone={over ? (state.counter === expected ? "good" : "bad") : state.lost ? "bad" : undefined}>
        {state.log.at(-1) ?? "You are the scheduler. Choose which thread runs next. To lose an update, let both threads load before either one stores."}
        {over && (state.counter === expected ? ` The counter is ${expected}, as it should be.${locked ? " With the lock, no order can break it." : " This order happened to be safe. Try another."}` : ` The counter ended at ${state.counter} instead of ${expected}. Now try it with a lock.`)}
      </Say>
      <button className="btn quiet" onClick={() => restart(locked)}>Start over</button>
      <Goals goals={[[did.lost, "Lose an update without a lock"], [did.waited, "Make a thread wait for the lock"], [did.safe, "Finish with the right total using the lock"]]} />
    </>
  );
}
