import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { learning } from "../learning/index.ts";
import type { FeedItem } from "../learning/api.ts";
import { type Session, itemLook, useApp } from "./app-state.ts";
import { Icon } from "./icons.tsx";
import { type Look, lookVars } from "./look.ts";
import { QuestionCard } from "./QuestionCard.tsx";
import { ReelView } from "./ReelView.tsx";
import { useSize } from "./ui/hooks.ts";

interface Props { session: Session; update(fn: (s: Session) => Session): void; autoplay: boolean }

export function Feed({ session, update, autoplay }: Props) {
  const app = useApp();
  const { bundle } = app;
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const { items, index } = session;
  const first = useRef(index);
  const looks = useRef(new Map<number, Look>());

  // Start where the session is, without animating there.
  useLayoutEffect(() => { if (h) ref.current!.scrollTop = index * h; }, [h]);

  const goTo = useCallback((i: number) => {
    const el = ref.current;
    if (el) el.scrollTo({ top: i * el.clientHeight, behavior: app.reduced ? "instant" : "smooth" });
  }, [app.reduced]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("dialog[open]") || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      const dir = e.key === "ArrowDown" || e.key === "PageDown" ? 1 : e.key === "ArrowUp" || e.key === "PageUp" ? -1 : 0;
      if (dir) { e.preventDefault(); goTo(Math.max(0, Math.min(items.length - 1, index + dir))); }
      if (e.key === "m") app.set({ muted: !app.settings.muted });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const onScroll = () => {
    const el = ref.current!;
    const at = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / el.clientHeight)));
    if (at !== index) update((s) => ({ ...s, index: at }));
  };

  const nextLabel = (i: number) => { const n = items[i + 1]; return !n || n.kind === "stop" ? "Finish" : n.kind === "question" ? "Try a question" : "Next lesson"; };

  return (
    <div className="feed" ref={ref} onScroll={onScroll} tabIndex={-1}>
      {items.map((item, i) => {
        const near = Math.abs(i - index) <= 1 && w > 0;
        // Answering can change what comes next. A card on screen keeps the look it arrived in.
        const look = looks.current.get(i) ?? itemLook(bundle, items, i);
        if (i <= index) looks.current.set(i, look);
        return (
          <div className="feed-item" key={`${i}-${item.kind}-${"reelId" in item ? item.reelId : "questionId" in item ? item.questionId : ""}`} style={{ background: look.bg }} inert={i !== index}>
            {near && item.kind === "reel" && (() => {
              const reel = bundle.reels.find((r) => r.id === item.reelId);
              return reel && <ReelView reel={reel} why={item.why} look={look} active={i === index} autoplay={autoplay || i !== first.current} w={w} h={h} nextLabel={nextLabel(i)} onNext={() => goTo(i + 1)} onBack={() => app.go("home")} />;
            })()}
            {near && item.kind === "question" && (() => {
              const q = bundle.questions.find((x) => x.id === item.questionId);
              return q && (
                <QuestionCard q={q} why={item.why} look={look} done={session.answers[i]} nextLabel={nextLabel(i)} onNext={() => goTo(i + 1)} onBack={() => app.go("home")}
                  onAnswer={(answer, confidence) => {
                    const grade = learning.grade(q, answer);
                    const last = app.record("answer", { questionId: q.id, conceptId: q.conceptId, correct: grade.correct, ...(grade.choiceId && { choiceId: grade.choiceId }), ...(confidence && { confidence }) });
                    update((s) => ({ ...s, answers: { ...s.answers, [i]: { answer, grade } }, items: [...s.items.slice(0, i + 1), ...learning.react(bundle, app.events, s.items.slice(i + 1), last, new Date(last.at))] }));
                  }} />
              );
            })()}
            {near && item.kind === "stop" && <StopCard item={item} look={look} session={session} last={i === items.length - 1}
              onMore={() => {
                const more = learning.planSession(bundle, app.events, session.mode ?? { kind: "continue" }, new Date());
                if (more.length < 2) return false;
                update((s) => ({ ...s, items: [...s.items, ...more] }));
                requestAnimationFrame(() => goTo(i + 1));
                return true;
              }} />}
          </div>
        );
      })}
    </div>
  );
}

function StopCard({ item, look, session, last, onMore }: { item: Extract<FeedItem, { kind: "stop" }>; look: Look; session: Session; last: boolean; onMore(): boolean }) {
  const app = useApp();
  const marks = Object.values(session.answers), right = marks.filter((a) => a.grade.correct).length;
  const more = last && learning.planSession(app.bundle, app.events, session.mode ?? { kind: "continue" }, new Date()).length > 1;
  const soon = [...app.progress.values()].flatMap((p) => (p.dueAt ? [Date.parse(p.dueAt)] : [])).sort((a, b) => a - b)[0];
  const shaky = [...app.progress.values()].filter((p) => p.state === "shaky").map((p) => app.bundle.concepts.find((c) => c.id === p.conceptId)!.title);
  return (
    <section className={`stop look-${look.id}`} style={lookVars(look)} aria-label="End of session">
      <h1>{item.reels + item.questions ? "Good place to stop" : "Nothing left here"}</h1>
      {item.reels + item.questions > 0 && <p className="big">{plural(item.reels, "lesson")} and {plural(item.questions, "question")}{marks.length > 0 && `, ${right} of ${marks.length} right`}.</p>}
      {shaky.length > 0 && <p>Worth another look: {shaky.slice(0, 3).join(", ")}.</p>}
      {soon && <p>{soon <= Date.now() ? "A review is due now." : `Next review ${when(soon)}.`} Coming back after a gap is what makes it stick.</p>}
      <div className="stack">
        <button className="btn" onClick={() => app.go("home")}>Stop here</button>
        {more ? <button className="btn quiet" onClick={onMore}>Keep going</button> : last && <p className="hint">You have reached the end of this set. Open the map to pick anything else.</p>}
        {!more && <button className="btn quiet" onClick={() => app.go("map")}><Icon name="map" size={20} />Open the map</button>}
      </div>
    </section>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export function when(t: number, now = Date.now()) {
  const days = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) { const m = Math.max(1, Math.round((t - now) / 60_000)); return m < 60 ? `in ${plural(m, "minute")}` : `in ${plural(Math.round(m / 60), "hour")}`; }
  return days === 1 ? "tomorrow" : `in ${days} days`;
}
