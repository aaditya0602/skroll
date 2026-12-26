/** A day-by-day plan up to an exam. An estimate that is worked out again after every answer, not a promise. */
import type { CourseBundle, Exam, StudyEvent } from "../schema/index.ts";
import type { ExamDay, ExamPlan } from "./api.ts";
import { INTERVAL_DAYS, MINUTE, conceptOf, mergeEvents, progress } from "./rules.ts";

export const QUESTION_MS = 35_000;
const MOST_MINUTES = 240;

/** The learner's own calendar day, as YYYY-MM-DD. */
export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Midnight of that day where the learner is. */
export const dateOf = (day: string, plus = 0) => { const [y, m, d] = day.split("-").map(Number) as [number, number, number]; return new Date(y, m - 1, d + plus); };
/** Counted in UTC, so a change to summer time does not lose a day. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / (24 * 60 * MINUTE));

/** The latest word on the exam. Null when there is none, or when none of its units is in the course any more. */
export function currentExam(bundle: CourseBundle, events: StudyEvent[]): Exam | null {
  const exam = mergeEvents(events, []).findLast((e) => e.kind === "exam")?.exam;
  const unitIds = exam?.unitIds.filter((id) => bundle.units.some((u) => u.id === id)) ?? [];
  return exam && unitIds.length ? { ...exam, unitIds } : null;
}

/** How long this learner takes per question, once there are enough answers to tell. */
function questionTime(events: StudyEvent[]): number {
  const times = mergeEvents(events, []).flatMap((e, i, all) => {
    const took = e.kind === "answer" && i > 0 ? Date.parse(e.at) - Date.parse(all[i - 1]!.at) : 0;
    return took >= 3_000 && took <= 5 * MINUTE ? [took] : [];
  }).sort((a, b) => a - b);
  return times.length < 8 ? QUESTION_MS : times[Math.floor(times.length / 2)]!;
}

export function examPlan(bundle: CourseBundle, events: StudyEvent[], exam: Exam, now: Date): ExamPlan {
  const today = dayOf(now), daysLeft = daysBetween(today, exam.date);
  const state = progress(bundle, events, now), perQuestion = questionTime(events);
  const reelMs = (id: string, role: "core" | "remedial") => bundle.reels.find((r) => r.conceptId === id && r.role === role)?.timeline.totalMs ?? 0;
  const scope = bundle.concepts.filter((c) => exam.unitIds.includes(c.unitId) && bundle.reels.some((r) => r.conceptId === c.id));

  // A lesson may need something from a unit that is not on the exam. The first one that does pays for it.
  const paid = new Set(scope.map((c) => c.id));
  const outside = (ids: string[]): number => ids.reduce((ms, id) => {
    if (paid.has(id) || state.get(id)?.state !== "new") return ms;
    paid.add(id);
    return ms + reelMs(id, "core") + outside(bundle.concepts.find((c) => c.id === id)?.prerequisites ?? []);
  }, 0);
  const newCost = new Map(scope.filter((c) => !state.get(c.id)!.attempts).map((c) => [c.id, (state.get(c.id)!.state === "new" ? reelMs(c.id, "core") + outside(c.prerequisites) : 0) + perQuestion]));

  const here = events.filter((e) => dayOf(new Date(e.at)) === today && scope.some((c) => c.id === conceptOf(bundle, e)));
  const spent = here.reduce((ms, e) => ms + (e.kind === "answer" ? perQuestion : e.kind === "reel-finish" ? (bundle.reels.find((r) => r.id === e.reelId)?.timeline.totalMs ?? 0) : 0), 0);
  const before = new Set(events.filter((e) => e.kind === "answer" && dayOf(new Date(e.at)) < today).map((e) => conceptOf(bundle, e)));
  const startedToday = scope.filter((c) => state.get(c.id)!.attempts > 0 && !before.has(c.id)).length;
  const lastAsked = (id: string) => Math.max(0, ...events.filter((e) => e.kind === "answer" && conceptOf(bundle, e) === id).map((e) => Date.parse(e.at)));

  const simulate = (minutes: number): { days: ExamDay[]; leftOver: string[] } => {
    const count = daysLeft < 0 ? 0 : Math.max(1, daysLeft);
    const fresh = [...newCost.keys()];
    const shaky = scope.filter((c) => state.get(c.id)!.state === "shaky").map((c) => c.id);
    /** Day each known concept comes up again, assuming the answers until then are right. */
    const due = new Map<string, number>(), streak = new Map<string, number>();
    for (const c of scope) {
      const p = state.get(c.id)!;
      if (!p.attempts || p.state === "shaky" || !p.dueAt) continue;
      due.set(c.id, daysBetween(today, dayOf(new Date(p.dueAt))));
      streak.set(c.id, p.streak);
    }
    const asked = scope.filter((c) => state.get(c.id)!.attempts > 0).map((c) => c.id).sort((a, b) => lastAsked(a) - lastAsked(b));
    const answered = (id: string, day: number, n: number) => {
      streak.set(id, n);
      due.set(id, day + INTERVAL_DAYS[Math.min(Math.max(n, 1), INTERVAL_DAYS.length) - 1]!);
      asked.splice(asked.indexOf(id) >>> 0, 1);
      asked.push(id);
    };
    const days: ExamDay[] = [];
    for (let d = 0; d < count; d++) {
      const day: ExamDay = { date: dayOf(dateOf(today, d)), fresh: [], repairs: [], reviews: [], ms: 0 };
      let left = minutes * MINUTE - (d === 0 ? spent : 0);
      const take = (list: string[], id: string, ms: number) => {
        if (ms > left) return false;
        left -= ms;
        day.ms += ms;
        list.push(id);
        return true;
      };
      for (const id of [...shaky]) if (take(day.repairs, id, reelMs(id, "remedial") + perQuestion)) { shaky.splice(shaky.indexOf(id), 1); answered(id, d, 1); }
      for (const id of [...due.keys()].filter((x) => due.get(x)! <= d && !day.repairs.includes(x)).sort((a, b) => due.get(a)! - due.get(b)!)) if (take(day.reviews, id, perQuestion)) answered(id, d, streak.get(id)! + 1);
      // An even pace, with the day before the exam kept free for going over everything.
      const daysForNew = Math.max(1, (count > 2 ? count - 1 : count) - d), done = d === 0 ? startedToday : 0;
      const target = Math.ceil((fresh.length + done) / daysForNew) - done;
      while (day.fresh.length < target && take(day.fresh, fresh[0]!, newCost.get(fresh[0]!)!)) answered(fresh.shift()!, d, 1);
      if (d === count - 1 && count > 1) for (const id of [...asked]) if (![...day.fresh, ...day.repairs, ...day.reviews].includes(id)) take(day.reviews, id, perQuestion);
      days.push(day);
    }
    return { days, leftOver: fresh };
  };

  const plan = simulate(exam.minutes);
  let minutesNeeded: number | null = exam.minutes;
  if (plan.leftOver.length) {
    minutesNeeded = null;
    for (let m = Math.ceil((exam.minutes + 1) / 5) * 5; m <= MOST_MINUTES && daysLeft >= 0; m += 5) if (!simulate(m).leftOver.length) { minutesNeeded = m; break; }
  }
  return { daysLeft, ...plan, minutesNeeded, minutesToday: Math.max(0, exam.minutes - Math.round(spent / MINUTE)), scope: scope.map((c) => c.id) };
}
