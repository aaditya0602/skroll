/** Grading, mastery evidence and review schedule. Pure functions: no clock, no storage. */
import type { CourseBundle, Question, StudyEvent } from "../schema/index.ts";
import type { Answer, ConceptProgress, Grade } from "./api.ts";

export const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A correct answer this long after an earlier one counts as a spaced recall. */
const RECALL_GAP = 20 * HOUR;
export const INTERVAL_DAYS = [1, 3, 7, 16, 35];

const sameSet = (a: string[], b: string[]) => {
  const x = new Set(a), y = new Set(b);
  return x.size === y.size && [...x].every((v) => y.has(v));
};
const lines = (s: string) => s.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n").trimEnd();

export function grade(q: Question, a: Answer): Grade {
  const wrongChoice = (choiceId: string | undefined, choices: { id: string; misconception?: string }[]): Grade => {
    const choice = choices.find((c) => c.id === choiceId);
    if (!choice) return { correct: false };
    return { correct: false, choiceId: choice.id, ...(choice.misconception && { misconception: choice.misconception }) };
  };
  switch (q.type) {
    case "mcq":
      if (a.type !== "mcq") break;
      return a.choiceId === q.answer ? { correct: true } : wrongChoice(a.choiceId, q.choices);
    case "multi":
      if (a.type !== "multi") break;
      if (sameSet(a.choiceIds, q.answers)) return { correct: true };
      // "First" wrong pick follows the question's order, so click order does not matter.
      return wrongChoice(q.choices.find((c) => a.choiceIds.includes(c.id) && !q.answers.includes(c.id))?.id, q.choices);
    case "truefalse":
      return { correct: a.type === "truefalse" && a.value === q.answer };
    case "order":
      return { correct: a.type === "order" && a.ids.length === q.answer.length && q.answer.every((id, i) => a.ids[i] === id) };
    case "numeric":
      return { correct: a.type === "numeric" && Math.abs(a.value - q.answer) <= q.tolerance + 1e-9 };
    case "output":
      return { correct: a.type === "output" && lines(a.value) === lines(q.answer) };
    case "match":
      return { correct: a.type === "match" && q.pairs.every((p) => a.pairs[p.id] === p.id) };
  }
  return { correct: false };
}

const byTime = (a: StudyEvent, b: StudyEvent) =>
  Date.parse(a.at) - Date.parse(b.at) || (a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0);

export function mergeEvents(a: StudyEvent[], b: StudyEvent[]): StudyEvent[] {
  return [...new Map([...a, ...b].map((e) => [e.eventId, e])).values()].sort(byTime);
}

/** The concept an event is about, falling back to its question or reel. */
export function conceptOf(bundle: CourseBundle, e: StudyEvent): string | undefined {
  return (
    e.conceptId ??
    bundle.questions.find((q) => q.id === e.questionId)?.conceptId ??
    bundle.reels.find((r) => r.id === e.reelId)?.conceptId
  );
}

export function progress(bundle: CourseBundle, events: StudyEvent[], now: Date): Map<string, ConceptProgress> {
  // `now` is part of the contract; state depends only on what happened, and callers compare dueAt to it.
  void now;
  const grouped = new Map<string, StudyEvent[]>();
  for (const e of mergeEvents(events, [])) {
    const id = conceptOf(bundle, e);
    if (id) grouped.set(id, [...(grouped.get(id) ?? []), e]);
  }

  const result = new Map<string, ConceptProgress>();
  for (const concept of bundle.concepts) {
    let seen = false, recalled = false, attempts = 0, correct = 0, streak = 0;
    let due: number | null = null, firstCorrect: number | null = null, lastCorrect: number | null = null;
    let last: StudyEvent | undefined;
    const wrong = new Map<string, Set<string>>(); // questionId -> misconceptions still open

    for (const e of grouped.get(concept.id) ?? []) {
      if (e.kind === "reel-open" || e.kind === "reel-finish") seen = true;
      if (e.kind !== "answer" || e.correct === undefined) continue;
      // The question was rewritten since. What was said about the old one proves nothing about the new one.
      if (e.questionId && e.bundleVersion < (bundle.questionsSince?.[e.questionId] ?? 0)) { seen = true; continue; }
      const at = Date.parse(e.at);
      attempts++;
      last = e;
      if (!e.correct) {
        streak = 0;
        // A miss cancels earlier recall: it has to be shown again after a gap.
        recalled = false;
        firstCorrect = null;
        due = at + 10 * MINUTE;
        const q = bundle.questions.find((x) => x.id === e.questionId);
        const text = q && "choices" in q ? q.choices.find((c) => c.id === e.choiceId)?.misconception : undefined;
        if (q && text) wrong.set(q.id, (wrong.get(q.id) ?? new Set()).add(text));
        continue;
      }
      correct++;
      if (e.questionId) wrong.delete(e.questionId);
      if (e.confidence === "guess") {
        due = at + DAY;
      } else {
        if (firstCorrect !== null && at - firstCorrect >= RECALL_GAP) recalled = true;
        firstCorrect ??= at;
        const spaced = due === null || at >= due || (lastCorrect !== null && at - lastCorrect >= RECALL_GAP);
        if (spaced) streak++;
        due = at + INTERVAL_DAYS[Math.min(Math.max(streak, 1), INTERVAL_DAYS.length) - 1]! * DAY;
      }
      lastCorrect = at;
    }

    const state = !last
      ? seen ? "seen" : "new"
      : !last.correct || last.confidence === "guess" ? "shaky" : recalled ? "recalled" : "practicing";
    result.set(concept.id, {
      conceptId: concept.id,
      state,
      attempts,
      correct,
      streak,
      dueAt: due === null ? null : new Date(due).toISOString(),
      misconceptions: [...new Set([...wrong.values()].flatMap((s) => [...s]))],
      weakPrerequisites: [],
    });
  }
  for (const concept of bundle.concepts) {
    result.get(concept.id)!.weakPrerequisites = concept.prerequisites.filter((id) => {
      const state = result.get(id)?.state;
      return state === "new" || state === "shaky";
    });
  }
  return result;
}
