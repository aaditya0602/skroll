import { useMemo, useState } from "react";
import { learning } from "../learning/index.ts";
import type { ConceptProgress, ConceptState, SessionMode } from "../learning/api.ts";
import { changedReels, itemLook, minutes, useApp } from "./app-state.ts";
import { ExamSection } from "./ExamSection.tsx";
import { Icon } from "./icons.tsx";
import { type Look, lookVars } from "./look.ts";
import { ReelStage } from "./ReelStage.tsx";
import { beatsOf } from "./playback.ts";
import type { Reel } from "../schema/index.ts";
import { useSize } from "./ui/hooks.ts";

export function Home() {
  const app = useApp();
  const { bundle, progress } = app;
  const plan = useMemo(() => learning.planSession(bundle, app.events, { kind: "continue" }, new Date()), [bundle, app.events]);
  const next = plan[0]!, stop = plan.at(-1)!;
  const list = [...progress.values()];
  const due = list.filter((p) => p.dueAt && Date.parse(p.dueAt) <= Date.now());
  const weak = list.some((p) => p.state === "shaky") || due.length > 0;
  const [unit, setUnit] = useState("");
  const missing = bundle.objectives.filter((o) => o.status === "missing");
  const changed = useMemo(() => changedReels(bundle, app.events), [bundle, app.events]);
  const look = itemLook(bundle, plan, 0);
  const reel = next.kind === "reel" ? bundle.reels.find((r) => r.id === next.reelId) : undefined;
  const question = next.kind === "question" ? bundle.questions.find((q) => q.id === next.questionId) : undefined;
  const built = (unitId: string) => bundle.concepts.some((c) => c.unitId === unitId && bundle.reels.some((r) => r.conceptId === c.id));
  const begin = (mode: SessionMode) => () => app.start(mode);

  return (
    <div className="page home">
      <h1>{bundle.title}</h1>

      <section className={`cover look-${look.id}`} style={{ ...lookVars(look), background: look.bg, color: look.ink }} aria-label="Next up">
        {reel ? <><Still reel={reel} look={look} /><div className="cover-text"><p>Next: {reel.title}</p><span>{minutes(reel.timeline.totalMs)}</span></div></>
          : question ? <div className="cover-q"><span>Next question</span><p>{question.prompt}</p></div>
          : <div className="cover-q"><p>You are up to date.</p><span>Nothing new is waiting. Pick any lesson from the map.</span></div>}
        {next.kind === "stop"
          ? <button className="btn" onClick={() => app.go("map")}>Open the map</button>
          : <button className="btn" onClick={begin({ kind: "continue" })}><Icon name="play" size={20} fill />Continue<small>{stop.kind === "stop" && `about ${stop.minutes} min`}</small></button>}
      </section>

      {changed.length > 0 && (
        <section aria-labelledby="h-changed">
          <h2 id="h-changed">New since you started</h2>
          <ul className="plain">{changed.slice(0, 4).map(({ reel: r, isNew }) => <li key={r.id}><button className="lesson" onClick={() => app.openReel(r.id)}><Icon name="play" size={20} fill /><span>{r.title}<small>{isNew ? "New lesson" : "Rewritten"}, {minutes(r.timeline.totalMs)}</small></span></button></li>)}</ul>
          {changed.length > 4 && <p className="hint">And {changed.length - 4} more, all on the map.</p>}
        </section>
      )}

      <section aria-labelledby="h-session">
        <h2 id="h-session">Choose a session</h2>
        <div className="choices">
          {([5, 10, 15] as const).map((m) => <button key={m} className="btn quiet" onClick={begin({ kind: "quick", minutes: m })}>{m} min</button>)}
          <button className="btn quiet" disabled={!weak} onClick={begin({ kind: "weak" })}>{due.length ? `${due.length} ${due.length === 1 ? "review" : "reviews"} due` : "Weak topics"}</button>
        </div>
        {!weak && <p className="hint">Weak topics opens up after your first answers.</p>}
        <form className="pick" onSubmit={(e) => { e.preventDefault(); if (unit) app.start({ kind: "unit", unitId: unit }); }}>
          <label className="sr" htmlFor="unit">Unit</label>
          <select id="unit" value={unit} onChange={(e) => setUnit(e.target.value)}><option value="">Pick a unit</option>{[...bundle.units].sort((a, b) => a.order - b.order).map((u) => <option key={u.id} value={u.id} disabled={!built(u.id)}>{u.title}{!built(u.id) && " (not built yet)"}</option>)}</select>
          <button className="btn quiet" disabled={!unit}>Start unit</button>
        </form>
      </section>

      <ExamSection />

      <ProgressStrip list={list} />

      {missing.length > 0 && (
        <section aria-labelledby="h-missing">
          <h2 id="h-missing">In the syllabus, but no material found</h2>
          <ul className="missing">{missing.map((o) => <li key={o.id}>{o.text}</li>)}</ul>
          <p className="hint">Skroll does not invent lessons for these. Add material and build again to cover them.</p>
        </section>
      )}
      <p className="hint where">{app.storage.label}</p>
    </div>
  );
}

/** A finished frame from the lesson itself: its first diagram. */
function Still({ reel, look }: { reel: Reel; look: Look }) {
  const [ref, { w }] = useSize<HTMLDivElement>();
  const scene = Math.max(0, reel.scenes.findIndex((s) => s.kind !== "hook"));
  const t = beatsOf(reel.timeline).findLast((b) => b.scene === scene)!.end - 1;
  const W = 390, H = 600, scale = w / W;
  return <div className="still" ref={ref} aria-hidden="true" inert>{w > 0 && <div style={{ transform: `scale(${scale})`, transformOrigin: "0 0", width: W, height: H, marginTop: -34 * scale }}><ReelStage reel={reel} t={t} look={look} w={W} h={H} reduced /></div>}</div>;
}

export const STATES: Record<ConceptState, { label: string; level: number }> = {
  new: { label: "Not started", level: 0 },
  seen: { label: "Seen", level: 1 },
  practicing: { label: "Practiced", level: 2 },
  shaky: { label: "Shaky", level: 2 },
  recalled: { label: "Recalled", level: 3 },
};

/** Three separate counts on purpose. Watching is not knowing, so there is no single score. */
function ProgressStrip({ list }: { list: ConceptProgress[] }) {
  const { bundle } = useApp();
  const n = list.length;
  const rows = [
    ["Seen", list.filter((p) => p.state !== "new").length, "You watched a lesson."],
    ["Practiced", list.filter((p) => p.attempts > 0).length, "You answered questions."],
    ["Recalled", list.filter((p) => p.state === "recalled").length, "Right again, a day or more later."],
  ] as const;
  const shaky = list.filter((p) => p.state === "shaky").length;
  return (
    <section aria-labelledby="h-progress">
      <h2 id="h-progress">Where you stand</h2>
      <div className="strip" aria-hidden="true">
        {list.map((p) => <span key={p.conceptId} className={p.state} title={`${bundle.concepts.find((c) => c.id === p.conceptId)?.title}: ${STATES[p.state].label}`}>{[3, 2, 1].map((l) => <i key={l} className={STATES[p.state].level >= l ? "on" : ""} />)}</span>)}
      </div>
      <dl className="counts">{rows.map(([label, count, text]) => <div key={label}><dt>{label}</dt><dd><b>{count}</b> of {n}</dd><dd className="hint">{text}</dd></div>)}</dl>
      {shaky > 0 && <p className="hint">{shaky} {shaky === 1 ? "concept is" : "concepts are"} shaky after your last answer.</p>}
    </section>
  );
}
