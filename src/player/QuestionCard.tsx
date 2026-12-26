import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Answer, FeedItem } from "../learning/api.ts";
import type { Question, StudyEvent } from "../schema/index.ts";
import { type Answered, sourceLine, useApp } from "./app-state.ts";
import { noise } from "./geometry.ts";
import { Icon } from "./icons.tsx";
import { type Look, lookVars } from "./look.ts";
import { Quote, Report } from "./ReelView.tsx";
import { Sheet } from "./ui/Sheet.tsx";

type Confidence = NonNullable<StudyEvent["confidence"]>;
const WHY: Record<Extract<FeedItem, { kind: "question" }>["why"], string> = { practice: "Practice", review: "Review", recheck: "One more try" };

/** The same order every time for one seed. Writers tend to put the right answer in the same few places, so no question is shown in the order it was written. */
export function shuffled<T extends { id: string }>(list: T[], seed: string, avoid?: string[]): T[] {
  const r = noise(seed);
  const out = list.map((x) => ({ x, k: r() })).sort((a, b) => a.k - b.k).map((o) => o.x);
  return avoid && out.every((x, i) => x.id === avoid[i]) ? [...out.slice(1), out[0]!] : out;
}

interface Props { q: Question; why: Extract<FeedItem, { kind: "question" }>["why"]; look: Look; done?: Answered; nextLabel: string; onAnswer(a: Answer, c?: Confidence): void; onNext(): void; onBack(): void }

export function QuestionCard({ q, why, look, done, nextLabel, onAnswer, onNext, onBack }: Props) {
  const { bundle, record } = useApp();
  const [draft, setDraft] = useState<Answer | null>(done?.answer ?? null);
  const [sure, setSure] = useState<Confidence>();
  const [drawer, setDrawer] = useState<"source" | "report" | null>(null);
  const result = useRef<HTMLDivElement>(null), wasDone = useRef(!!done);
  useEffect(() => {
    if (done && !wasDone.current) { result.current?.focus({ preventScroll: true }); result.current?.scrollIntoView({ block: "nearest" }); }
    wasDone.current = !!done;
  }, [done]);
  const field = { q, draft, set: setDraft, locked: !!done };

  return (
    <section className={`question look-${look.id}`} style={lookVars(look)} aria-label="Question">
      <header className="reel-top">
        <button className="icon-btn" onClick={onBack} aria-label="Back to home"><Icon name="back" /></button>
        <div className="reel-name"><b>{bundle.concepts.find((c) => c.id === q.conceptId)?.title}</b><span>{WHY[why]}</span></div>
        <button className="icon-btn" onClick={() => setDrawer("report")} aria-label="Report this question"><Icon name="report" /></button>
      </header>
      <form className="q-scroll" onSubmit={(e) => { e.preventDefault(); if (draft && !done) onAnswer(draft, sure); }}>
        <h2>{q.prompt}</h2>
        {q.code && <pre tabIndex={0} aria-label="Code">{q.code}</pre>}
        <Fields {...field} />
        {!done ? (
          <div className="q-go">
            {draft && (
              <fieldset className="sure"><legend>How sure are you? <span>Optional</span></legend>
                {(["guess", "unsure", "sure"] as const).map((c) => <label key={c} className={sure === c ? "on" : ""}><input type="radio" name={`sure-${q.id}`} checked={sure === c} onChange={() => setSure(c)} />{c === "guess" ? "Guessing" : c === "unsure" ? "Not sure" : "Sure"}</label>)}
              </fieldset>
            )}
            <button className="btn" disabled={!draft}>Check answer</button>
          </div>
        ) : (
          <div className={`result ${done.grade.correct ? "right" : "wrong"}`} ref={result} tabIndex={-1} role="status">
            <h3>{done.grade.correct ? "Correct" : "Not quite"}</h3>
            {done.grade.misconception && <p className="belief">{done.grade.misconception}</p>}
            {!done.grade.correct && <Truth q={q} />}
            <p>{q.rationale}</p>
            <div className="row">
              <button type="button" className="btn quiet" onClick={() => setDrawer("source")}>Source</button>
              <button type="button" className="btn" onClick={onNext}>{nextLabel}<Icon name="down" size={20} /></button>
            </div>
          </div>
        )}
      </form>
      {drawer === "report" && <Sheet title="Report a problem" theme={look.id} style={lookVars(look)} onClose={() => setDrawer(null)}><Report reasons={["The answer is wrong", "More than one answer is right", "It is confusing", "Something else"]} about="this question" back="Back to the question" onSend={(note) => record("report", { questionId: q.id, conceptId: q.conceptId, note })} onClose={() => setDrawer(null)} /></Sheet>}
      {drawer === "source" && <Sheet title="Source" theme={look.id} style={lookVars(look)} onClose={() => setDrawer(null)}>{q.evidence.map((e, i) => <Quote key={i} text={e.quote} from={sourceLine(bundle, e)} />)}</Sheet>}
    </section>
  );
}

/** The right answer in words, for types where the marks on the options do not already show it. */
function Truth({ q }: { q: Question }) {
  if (q.type === "numeric") return <p>The answer is <b>{q.answer}{q.unit ? ` ${q.unit}` : ""}</b>.</p>;
  if (q.type === "output") return <div>It prints:<pre>{q.answer}</pre></div>;
  if (q.type === "order") return <div>The right order:<ol>{q.answer.map((id) => <li key={id}>{q.items.find((x) => x.id === id)?.text}</li>)}</ol></div>;
  if (q.type === "match") return <div>The right pairs:<ul>{q.pairs.map((p) => <li key={p.id}><b>{p.left}:</b> {p.right}</li>)}</ul></div>;
  return null;
}

interface FieldProps { q: Question; draft: Answer | null; set(a: Answer | null): void; locked: boolean }

function Fields({ q, draft, set, locked }: FieldProps) {
  switch (q.type) {
    case "mcq": case "truefalse": {
      const options = q.type === "mcq" ? shuffled(q.choices, q.id) : [{ id: "true", text: "True" }, { id: "false", text: "False" }];
      const right = q.type === "mcq" ? q.answer : String(q.answer);
      const picked = draft?.type === "mcq" ? draft.choiceId : draft?.type === "truefalse" ? String(draft.value) : undefined;
      return (
        <fieldset className={`options${q.type === "truefalse" ? " two" : ""}`} disabled={locked}><legend>Choose one</legend>
          {options.map((c) => (
            <Option key={c.id} type="radio" name={q.id} on={picked === c.id} mark={!locked ? undefined : c.id === right ? "right" : picked === c.id ? "wrong" : undefined}
              onPick={() => set(q.type === "mcq" ? { type: "mcq", choiceId: c.id } : { type: "truefalse", value: c.id === "true" })}>{c.text}</Option>
          ))}
        </fieldset>
      );
    }
    case "multi": {
      const ids = draft?.type === "multi" ? draft.choiceIds : [];
      return (
        <fieldset className="options" disabled={locked}><legend>Choose all that apply</legend>
          {shuffled(q.choices, q.id).map((c) => {
            const on = ids.includes(c.id);
            return <Option key={c.id} type="checkbox" name={c.id} on={on} mark={!locked ? undefined : q.answers.includes(c.id) ? "right" : on ? "wrong" : undefined}
              onPick={() => { const next = on ? ids.filter((x) => x !== c.id) : [...ids, c.id]; set(next.length ? { type: "multi", choiceIds: next } : null); }}>{c.text}</Option>;
          })}
        </fieldset>
      );
    }
    case "order": return <OrderField q={q} draft={draft} set={set} locked={locked} />;
    case "match": return <MatchField q={q} draft={draft} set={set} locked={locked} />;
    case "numeric": return <NumericField q={q} draft={draft} set={set} locked={locked} />;
    case "output":
      return <label className="field">Exact output<textarea className="mono" rows={2} spellCheck={false} autoCapitalize="off" autoCorrect="off" readOnly={locked} value={draft?.type === "output" ? draft.value : ""} onChange={(e) => set(e.target.value.trim() ? { type: "output", value: e.target.value } : null)} /></label>;
  }
}

function Option({ type, name, on, mark, onPick, children }: { type: "radio" | "checkbox"; name: string; on: boolean; mark?: "right" | "wrong"; onPick(): void; children: ReactNode }) {
  return (
    <label className={`option${on ? " on" : ""}${mark ? ` ${mark}` : ""}`}>
      <input type={type} name={name} checked={on} onChange={onPick} />
      <span className="tick" aria-hidden="true">{mark === "wrong" ? <Icon name="close" size={18} /> : (mark === "right" || on) && <Icon name="check" size={18} />}</span>
      <span>{children}</span>
      {mark && <span className="sr">{mark === "right" ? "Correct answer" : "Your answer, not correct"}</span>}
    </label>
  );
}

function NumericField({ q, draft, set, locked }: Omit<FieldProps, "q"> & { q: Extract<Question, { type: "numeric" }> }) {
  const [text, setText] = useState(draft?.type === "numeric" ? String(draft.value) : "");
  return (
    <label className="field">Your answer
      <span className="unit"><input className="mono" inputMode="decimal" autoComplete="off" readOnly={locked} value={text}
        onChange={(e) => { setText(e.target.value); const n = Number(e.target.value.replace(/[\s,]/g, "") || "x"); set(Number.isFinite(n) ? { type: "numeric", value: n } : null); }} />{q.unit && <span>{q.unit}</span>}</span>
    </label>
  );
}

function OrderField({ q, set, draft, locked }: Omit<FieldProps, "q"> & { q: Extract<Question, { type: "order" }> }) {
  const items = useMemo(() => shuffled(q.items, q.id, q.answer), [q]);
  const [picked, setPicked] = useState<string[]>(draft?.type === "order" ? draft.ids : []);
  const pick = (id: string) => {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    setPicked(next);
    set(next.length === items.length ? { type: "order", ids: next } : null);
  };
  return (
    <div className="options" role="group" aria-label="Tap the steps in order">
      <p className="hint">Tap the steps in order. Tap again to take one back.</p>
      {items.map((x) => {
        const n = picked.indexOf(x.id) + 1, mark = locked ? (q.answer[n - 1] === x.id ? " right" : " wrong") : "";
        return <button type="button" key={x.id} className={`option${n ? " on" : ""}${mark}`} disabled={locked} onClick={() => pick(x.id)} aria-label={`${x.text}${n ? `, step ${n}` : ", not placed"}`}><span className="tick num" aria-hidden="true">{n || ""}</span><span>{x.text}</span></button>;
      })}
    </div>
  );
}

function MatchField({ q, set, draft, locked }: Omit<FieldProps, "q"> & { q: Extract<Question, { type: "match" }> }) {
  const bank = useMemo(() => shuffled(q.pairs, `${q.id}m`, q.pairs.map((p) => p.id)), [q]);
  const [pairs, setPairs] = useState<Record<string, string>>(draft?.type === "match" ? draft.pairs : {});
  const pick = (left: string, right: string) => {
    // Each option belongs to one row, so choosing it again moves it.
    const next = { ...Object.fromEntries(Object.entries(pairs).filter(([, r]) => r !== right)), [left]: right };
    setPairs(next);
    set(Object.keys(next).length === q.pairs.length ? { type: "match", pairs: next } : null);
  };
  const letter = (i: number) => "ABCDE"[i]!;
  return (
    <div className="match">
      <ul className="bank">{bank.map((p, i) => <li key={p.id}><b>{letter(i)}</b>{p.right}</li>)}</ul>
      {q.pairs.map((p) => (
        <fieldset key={p.id} disabled={locked} className={locked ? (pairs[p.id] === p.id ? "right" : "wrong") : ""}><legend>{p.left}</legend>
          <div className="letters">{bank.map((o, i) => <label key={o.id} className={pairs[p.id] === o.id ? "on" : ""}><input type="radio" name={`${q.id}-${p.id}`} checked={pairs[p.id] === o.id} onChange={() => pick(p.id, o.id)} aria-label={`${letter(i)}: ${o.right}`} />{letter(i)}</label>)}</div>
        </fieldset>
      ))}
    </div>
  );
}
