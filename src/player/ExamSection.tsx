import { useMemo, useState } from "react";
import { learning } from "../learning/index.ts";
import { dateOf, dayOf, daysBetween } from "../learning/exam.ts";
import type { ExamDay, ExamPlan } from "../learning/api.ts";
import type { CourseDate, Exam } from "../schema/index.ts";
import { minutes, plural, sourceLine, useApp } from "./app-state.ts";
import { Icon } from "./icons.tsx";
import { Sheet } from "./ui/Sheet.tsx";

const short = (day: string) => dateOf(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const inDays = (n: number) => (n === 0 ? "is today" : n === 1 ? "is tomorrow" : `is in ${n} days`);
const counts = (d: ExamDay) => [d.repairs.length && plural(d.repairs.length, "repair"), d.fresh.length && `${d.fresh.length} new`, d.reviews.length && plural(d.reviews.length, "review")].filter(Boolean).join(", ");

export function ExamSection() {
  const app = useApp();
  const { bundle, events } = app;
  const [sheet, setSheet] = useState<"form" | "days" | null>(null);
  const exam = useMemo(() => learning.currentExam(bundle, events), [bundle, events]);
  const plan = useMemo(() => exam && learning.examPlan(bundle, events, exam, new Date()), [bundle, events, exam]);
  const today = dayOf(new Date());
  const found = (bundle.dates ?? []).filter((d) => d.kind === "exam" && d.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
  const name = bundle.dates?.find((d) => d.kind === "exam" && d.date === exam?.date)?.label ?? "Your exam";

  return (
    <section aria-labelledby="h-exam" className="exam">
      {!exam || !plan ? (
        <>
          <h2 id="h-exam">Exam coming up?</h2>
          <p className="hint">{found[0] ? `Your files mention ${found[0].label} on ${short(found[0].date)}. ` : ""}Set a date and Skroll spreads the lessons and reviews over the days you have.</p>
          <button className="btn quiet" onClick={() => setSheet("form")}>Plan for an exam</button>
        </>
      ) : plan.daysLeft < 0 ? (
        <>
          <h2 id="h-exam">{name} was on {short(exam.date)}</h2>
          <p className="hint">Hope it went well. Your progress stays, and reviews carry on as usual.</p>
          <div className="row wrap"><button className="btn quiet" onClick={() => setSheet("form")}>Plan another exam</button><button className="btn quiet" onClick={() => app.record("exam", {})}>Remove this one</button></div>
        </>
      ) : (
        <>
          <h2 id="h-exam">{name} {inDays(plan.daysLeft)}</h2>
          <Today exam={exam} plan={plan} />
          <TooMuch exam={exam} plan={plan} />
          <div className="row wrap"><button className="btn quiet" onClick={() => setSheet("days")}>See every day</button><button className="btn quiet" onClick={() => setSheet("form")}>Change</button></div>
        </>
      )}
      {sheet === "form" && <Sheet title="Plan for an exam" onClose={() => setSheet(null)}><ExamForm exam={exam} found={found} onDone={(e) => { app.record("exam", e ? { exam: e } : {}); setSheet(null); }} /></Sheet>}
      {sheet === "days" && plan && <Sheet title="Day by day" onClose={() => setSheet(null)}><Days days={plan.days} /></Sheet>}
    </section>
  );
}

function Today({ exam, plan }: { exam: Exam; plan: ExamPlan }) {
  const app = useApp();
  const day = plan.days[0]!, known = plan.scope.filter((id) => app.progress.get(id)!.attempts > 0).length;
  const recalled = plan.scope.filter((id) => app.progress.get(id)!.state === "recalled").length;
  const some = day.fresh.length + day.repairs.length + day.reviews.length > 0;
  const start = (all: boolean) => app.start({ kind: "exam", unitIds: exam.unitIds, minutes: all ? exam.minutes : Math.max(plan.minutesToday, 5), fresh: day.fresh.length, all });
  return (
    <>
      <p>{some ? `Today: ${counts(day)}.` : plan.minutesToday === 0 ? "Today's share is done." : "Nothing is due today."} So far you have practiced {known} of {plan.scope.length} topics and recalled {recalled} after a day or more.</p>
      {some ? <button className="btn" onClick={() => start(plan.daysLeft <= 1)}><Icon name="play" size={20} fill />Study today's plan<small>about {minutes(Math.max(60_000, Math.round(day.ms / 60_000) * 60_000))}</small></button>
        : known > 0 && <button className="btn quiet" onClick={() => start(true)}>Go over what you know</button>}
    </>
  );
}

/** Says so plainly when the time does not work out, instead of squeezing it in. */
function TooMuch({ exam, plan }: { exam: Exam; plan: ExamPlan }) {
  const { bundle } = useApp();
  const n = plan.leftOver.length;
  if (!n) return null;
  const names = plan.leftOver.slice(0, 3).map((id) => bundle.concepts.find((c) => c.id === id)!.title).join(", ");
  return <p className="warn">{plural(n, "topic")} will not fit at {exam.minutes} minutes a day: {names}{n > 3 ? ` and ${n - 3} more` : ""}. {plan.minutesNeeded ? `About ${plan.minutesNeeded} minutes a day would cover everything.` : "There is not enough time left for all of it, so choose fewer units or start with what matters most."}</p>;
}

function Days({ days }: { days: ExamDay[] }) {
  const { bundle } = useApp();
  const title = (id: string) => bundle.concepts.find((c) => c.id === id)!.title;
  return (
    <>
      <p className="hint">An estimate. It is worked out again after every answer, and it assumes you get reviews right.</p>
      <ol className="days plain">
        {days.map((d) => (
          <li key={d.date}>
            {d.ms === 0 ? <div className="day"><b>{short(d.date)}</b><span>Free</span></div> : (
              <details><summary className="day"><b>{short(d.date)}</b><span>{counts(d)}<small>{minutes(Math.max(60_000, Math.round(d.ms / 60_000) * 60_000))}</small></span><Icon name="down" size={18} /></summary>
                {([["Another way in", d.repairs], ["New", d.fresh], ["Review", d.reviews]] as const).map(([label, ids]) => ids.length > 0 && <p key={label}><b>{label}:</b> {ids.map(title).join(", ")}</p>)}
              </details>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

function ExamForm({ exam, found, onDone }: { exam: Exam | null; found: CourseDate[]; onDone(e: Exam | null): void }) {
  const { bundle } = useApp();
  const today = dayOf(new Date());
  const units = [...bundle.units].sort((a, b) => a.order - b.order).filter((u) => bundle.concepts.some((c) => c.unitId === u.id));
  const [date, setDate] = useState(exam && exam.date >= today ? exam.date : (found[0]?.date ?? ""));
  const [picked, setPicked] = useState(exam?.unitIds ?? units.map((u) => u.id));
  const [mins, setMins] = useState(String(exam?.minutes ?? 20));
  const m = Number(mins), ok = date >= today && daysBetween(today, date) <= 366 && picked.length > 0 && Number.isInteger(m) && m >= 5 && m <= 240;
  const from = found.find((d) => d.date === date);
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok) onDone({ date, unitIds: picked, minutes: m }); }}>
      <label className="field">Date of the exam<input type="date" required min={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
      {from && <p className="hint">{sourceLine(bundle, from.evidence[0]!)} says “{from.evidence[0]!.quote}” Change it if that is out of date.</p>}
      {found.length > 1 && <div className="row wrap">{found.slice(0, 4).map((d) => <button type="button" key={d.date + d.label} className={`btn quiet${d.date === date ? " on" : ""}`} aria-pressed={d.date === date} onClick={() => setDate(d.date)}>{d.label}</button>)}</div>}
      <fieldset className="radios"><legend>What does it cover?</legend>
        {units.map((u) => <label key={u.id}><input type="checkbox" checked={picked.includes(u.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, u.id] : picked.filter((x) => x !== u.id))} />{u.title}</label>)}
      </fieldset>
      <label className="field">Minutes a day<input type="number" inputMode="numeric" required min={5} max={240} step={5} value={mins} onChange={(e) => setMins(e.target.value)} /></label>
      <button className="btn" disabled={!ok}>{exam ? "Save changes" : "Make the plan"}</button>
      {exam && <button type="button" className="btn quiet" onClick={() => onDone(null)}>Remove the exam</button>}
    </form>
  );
}
