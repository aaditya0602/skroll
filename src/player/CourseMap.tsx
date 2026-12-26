import { useMemo, useState } from "react";
import type { Concept } from "../schema/index.ts";
import type { ConceptState } from "../learning/api.ts";
import { minutes, noteOn, useApp } from "./app-state.ts";
import { STATES } from "./Home.tsx";
import { Icon } from "./icons.tsx";

const ROW = 64, INDENT = 20;

/** Column for each concept: one step right of its deepest prerequisite in the same unit. */
export function depths(concepts: Concept[]): Record<string, number> {
  const d: Record<string, number> = {};
  for (const c of concepts) d[c.id] = Math.min(4, Math.max(-1, ...c.prerequisites.map((p) => d[p] ?? -1)) + 1);
  return d;
}

export function CourseMap() {
  const app = useApp();
  const { bundle } = app;
  const [query, setQuery] = useState(""), [open, setOpen] = useState<string | null>(null);
  const units = useMemo(() => [...bundle.units].sort((a, b) => a.order - b.order), [bundle]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? bundle.concepts.filter((c) => words.every((x) => `${c.title} ${c.summary} ${bundle.reels.filter((r) => r.conceptId === c.id).map((r) => r.title).join(" ")}`.toLowerCase().includes(x))) : null;
  const saved = app.saved.flatMap((id) => bundle.reels.filter((r) => r.id === id));
  const toggle = (id: string) => setOpen(open === id ? null : id);

  return (
    <div className="page map">
      <h1>Course map</h1>
      <label className="search"><Icon name="search" size={20} /><span className="sr">Search concepts</span><input type="search" placeholder="Search concepts" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      {hits ? (
        <section aria-live="polite">
          <h2>{hits.length ? `${hits.length} found` : "Nothing found"}</h2>
          {!hits.length && <p className="hint">Try fewer or different words.</p>}
          <ul className="plain">{hits.map((c) => <li key={c.id}><Row c={c} open={open === c.id} onToggle={() => toggle(c.id)} /></li>)}</ul>
        </section>
      ) : (
        <>
          {saved.length > 0 && (
            <section><h2>Saved lessons</h2><ul className="plain">{saved.map((r) => <li key={r.id}><button className="lesson" onClick={() => app.openReel(r.id)}><Icon name="save" size={20} fill /><span>{r.title}<small>{minutes(r.timeline.totalMs)}</small>{noteOn(app.events, r.id) && <small className="note">{noteOn(app.events, r.id)}</small>}</span></button></li>)}</ul>
              {saved.length > 1 && <button className="btn quiet wide" onClick={() => app.start({ kind: "saved", reelIds: saved.map((r) => r.id) })}>Study all {saved.length} saved lessons</button>}
            </section>
          )}
          <Legend />
          {units.map((u) => <UnitGraph key={u.id} title={u.title} concepts={bundle.concepts.filter((c) => c.unitId === u.id)} open={open} onToggle={toggle} missing={bundle.objectives.filter((o) => o.unitId === u.id && o.status === "missing").map((o) => o.text)} />)}
        </>
      )}
    </div>
  );
}

const Legend = () => <ul className="legend" aria-label="What the marks mean">{(["new", "seen", "practicing", "recalled", "shaky"] as const).map((s) => <li key={s}><svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden="true"><Dot state={s} /></svg>{STATES[s].label}</li>)}</ul>;

/** The mark changes shape as well as colour. */
function Dot({ state }: { state: ConceptState }) {
  return (
    <g className={`dot ${state}`}>
      <circle r="7" />
      {state === "seen" && <circle className="in" r="2.6" />}
      {state === "practicing" && <path className="in" d="M0 -7A7 7 0 010 7z" />}
      {state === "shaky" && <path className="bar" d="M0 -3.4V.6M0 3.1v.1" />}
      {state === "recalled" && <path className="bar" d="M-3 .2L-.8 2.5 3.2 -2.2" />}
    </g>
  );
}

function UnitGraph({ title, concepts, open, onToggle, missing }: { title: string; concepts: Concept[]; open: string | null; onToggle(id: string): void; missing: string[] }) {
  const app = useApp();
  const depth = depths(concepts);
  const rail = 20 + Math.max(0, ...Object.values(depth)) * INDENT + 12;
  const x = (id: string) => 14 + depth[id]! * INDENT, y = (i: number) => i * ROW + ROW / 2;
  const at = Object.fromEntries(concepts.map((c, i) => [c.id, i]));
  const openAt = concepts.findIndex((c) => c.id === open);
  return (
    <section className="unit">
      <h2>{title}</h2>
      <div className="graph">
        {/* Lines run from each concept down to the ones that build on it. Two pieces, so an open row can push them apart. */}
        {[0, 1].map((part) => {
          const from = part === 0 ? 0 : openAt + 1, to = part === 0 ? (openAt < 0 ? concepts.length : openAt + 1) : concepts.length;
          if (part === 1 && openAt < 0) return null;
          return (
            <div key={part} className="part">
              <svg className="rail" width={rail} height={(to - from) * ROW} viewBox={`0 ${from * ROW} ${rail} ${(to - from) * ROW}`} aria-hidden="true">
                {concepts.flatMap((c, i) => c.prerequisites.filter((p) => p in at).map((p) => {
                  const x0 = x(p), x1 = x(c.id), y0 = y(at[p]!) + 7, y1 = y(i);
                  return <path key={`${p}${c.id}`} className={app.progress.get(p)?.state === "new" ? "edge todo" : "edge"} d={`M${x0} ${y0}V${y1 - 14}Q${x0} ${y1} ${x0 + 12} ${y1}H${x1 - 8}`} />;
                }))}
                {concepts.map((c, i) => <g key={c.id} transform={`translate(${x(c.id)} ${y(i)})`}><Dot state={app.progress.get(c.id)?.state ?? "new"} /></g>)}
              </svg>
              <ul className="plain">{concepts.slice(from, to).map((c) => <li key={c.id}><Row c={c} open={open === c.id} onToggle={() => onToggle(c.id)} fixed /></li>)}</ul>
            </div>
          );
        })}
      </div>
      {missing.length > 0 && <div className="gap"><b>No material found for</b><ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul></div>}
    </section>
  );
}

function Row({ c, open, onToggle, fixed }: { c: Concept; open: boolean; onToggle(): void; fixed?: boolean }) {
  const app = useApp();
  const { bundle, progress } = app;
  const state = progress.get(c.id)?.state ?? "new";
  const title = (id: string) => bundle.concepts.find((x) => x.id === id)?.title ?? id;
  const elsewhere = c.prerequisites.filter((p) => bundle.concepts.find((x) => x.id === p)?.unitId !== c.unitId);
  const unmet = c.prerequisites.filter((p) => progress.get(p)?.state === "new");
  const reels = bundle.reels.filter((r) => r.conceptId === c.id);
  const p = progress.get(c.id);
  return (
    <>
      <button className="concept" aria-expanded={open} onClick={onToggle} style={fixed ? { height: ROW } : undefined}>
        <span><b>{c.title}</b><small>{STATES[state].label}{elsewhere.length > 0 && `. Needs ${elsewhere.map(title).join(", ")}`}</small></span><Icon name={open ? "up" : "down"} size={18} />
      </button>
      {open && (
        <div className="detail">
          <p>{c.summary}</p>
          {c.prerequisites.length > 0 && <p className="hint">Builds on {c.prerequisites.map(title).join(" and ")}.{unmet.length > 0 && ` You have not seen ${unmet.map(title).join(" or ")} yet. You can still watch this now.`}</p>}
          {p && p.attempts > 0 && <p className="hint">{p.correct} of {p.attempts} answers right.</p>}
          {p?.misconceptions.map((m) => <p key={m} className="hint">{m}</p>)}
          {reels.map((r) => <button key={r.id} className="lesson" onClick={() => app.openReel(r.id)}><Icon name="play" size={20} fill /><span>{r.title}<small>{r.role === "remedial" ? "Another way in, " : ""}{minutes(r.timeline.totalMs)}</small></span></button>)}
          {!reels.length && <p className="hint">No lesson has been built for this yet.</p>}
        </div>
      )}
    </>
  );
}
