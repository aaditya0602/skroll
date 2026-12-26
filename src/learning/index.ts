/** The Learning contract. This file is feed order: what goes into a session and how an answer changes it. */
import type { Concept, CourseBundle, StudyEvent } from "../schema/index.ts";
import type { FeedItem, Learning, SessionMode } from "./api.ts";
import { QUESTION_MS, currentExam, examPlan } from "./exam.ts";
import { MINUTE, conceptOf, grade, mergeEvents, progress } from "./rules.ts";

const DEFAULT_MINUTES = 12;
/** A miss or repair within this window belongs to the current session. */
const SESSION_WINDOW = 30 * MINUTE;

type ReelWhy = Extract<FeedItem, { kind: "reel" }>["why"];
type QuestionWhy = Extract<FeedItem, { kind: "question" }>["why"];

const cost = (bundle: CourseBundle, item: FeedItem) =>
  item.kind === "reel" ? (bundle.reels.find((r) => r.id === item.reelId)?.timeline.totalMs ?? 0)
  : item.kind === "question" ? QUESTION_MS
  : 0;

function content(bundle: CourseBundle, events: StudyEvent[]) {
  const asked = new Map<string, number>();
  for (const e of events) {
    if (e.kind === "answer" && e.questionId) asked.set(e.questionId, Math.max(Date.parse(e.at), asked.get(e.questionId) ?? 0));
  }
  const reel = (conceptId: string, role: "core" | "remedial", why: ReelWhy): FeedItem[] => {
    const r = bundle.reels.find((x) => x.conceptId === conceptId && x.role === role);
    return r ? [{ kind: "reel", reelId: r.id, why }] : [];
  };
  /** Never-asked first, then least recently asked; `avoid` only if there is nothing else. */
  const question = (conceptId: string, why: QuestionWhy, avoid: (string | undefined)[] = []): FeedItem[] => {
    const rank = (id: string) => (avoid.includes(id) ? Infinity : (asked.get(id) ?? 0));
    const [q] = bundle.questions.filter((x) => x.conceptId === conceptId).sort((a, b) => rank(a.id) - rank(b.id) || 0);
    return q ? [{ kind: "question", questionId: q.id, why }] : [];
  };
  return { reel, question };
}

export function planSession(bundle: CourseBundle, events: StudyEvent[], mode: SessionMode, now: Date): FeedItem[] {
  const state = progress(bundle, events, now);
  const { reel, question } = content(bundle, events);
  const due = (c: Concept) => {
    const at = state.get(c.id)!.dueAt;
    return at !== null && Date.parse(at) <= now.getTime() ? Date.parse(at) : null;
  };
  /** Each block is one concept's items, kept together when the budget allows. */
  let blocks: FeedItem[][];

  if (mode.kind === "weak") {
    const lastAnswer = new Map<string, number>();
    for (const e of mergeEvents(events, [])) {
      const id = e.kind === "answer" ? conceptOf(bundle, e) : undefined;
      if (id) lastAnswer.set(id, Date.parse(e.at));
    }
    const shaky = bundle.concepts
      .filter((c) => state.get(c.id)!.state === "shaky")
      .sort((a, b) => lastAnswer.get(b.id)! - lastAnswer.get(a.id)!);
    const overdue = bundle.concepts
      .filter((c) => state.get(c.id)!.state !== "shaky" && due(c) !== null)
      .sort((a, b) => due(a)! - due(b)!);
    blocks = [...shaky, ...overdue].map((c) => {
      const remedial = reel(c.id, "remedial", "repair");
      return [...(remedial.length ? remedial : reel(c.id, "core", "review")), ...question(c.id, "review")];
    });
  } else if (mode.kind === "saved") {
    blocks = mode.reelIds.flatMap((id) => {
      const r = bundle.reels.find((x) => x.id === id);
      return r ? [[{ kind: "reel", reelId: id, why: "review" }, ...question(r.conceptId, "review")] satisfies FeedItem[]] : [];
    });
  } else {
    const units = mode.kind === "unit" ? [mode.unitId] : mode.kind === "exam" ? mode.unitIds : null;
    const inScope = bundle.concepts.filter((c) => !units || units.includes(c.unitId));
    // A miss whose second explanation was never finished comes first: the student stopped in the middle of it.
    const repairs = inScope.flatMap((c) => {
      const own = mergeEvents(events, []).filter((e) => conceptOf(bundle, e) === c.id);
      const miss = own.findLastIndex((e) => e.kind === "answer");
      const [remedial] = reel(c.id, "remedial", "repair");
      if (own[miss]?.correct !== false || remedial?.kind !== "reel") return [];
      if (own.slice(miss).some((e) => e.kind === "reel-finish" && e.reelId === remedial.reelId)) return [];
      return [{ id: c.id, block: [remedial, ...question(c.id, "recheck")] }];
    });
    const reviews = inScope
      .filter((c) => due(c) !== null && !repairs.some((r) => r.id === c.id))
      .sort((a, b) => due(a)! - due(b)!)
      .map((c) => question(c.id, "review"))
      .filter((b) => b.length);

    const hasContent = (id: string) => bundle.reels.some((r) => r.conceptId === id) || bundle.questions.some((q) => q.conceptId === id);
    // Seen already, or nothing to show: either way it cannot hold back what depends on it.
    const known = new Set(bundle.concepts.filter((c) => state.get(c.id)!.state !== "new" || !hasContent(c.id)).map((c) => c.id));
    const news: FeedItem[][] = [];
    /** Limited to some units: introduce a missing outside prerequisite (and its own) with just its core reel. */
    const require = (id: string): boolean => {
      if (known.has(id)) return true;
      const c = bundle.concepts.find((x) => x.id === id);
      if (!c) return true;
      if (!units || units.includes(c.unitId) || !c.prerequisites.every(require)) return false;
      const core = reel(id, "core", "prerequisite");
      news.push(core.length ? core : question(id, "practice"));
      known.add(id);
      return true;
    };
    let fresh = 0;
    for (const c of inScope) {
      if (mode.kind === "exam" && fresh >= mode.fresh) break;
      const p = state.get(c.id)!;
      if (p.attempts > 0 || !hasContent(c.id)) continue;
      if (p.state === "seen") {
        const q = question(c.id, "practice"); // watched but never answered: ask, do not replay
        if (q.length) { news.push(q); fresh++; }
      } else if (c.prerequisites.every(require)) {
        news.push([...reel(c.id, "core", "new"), ...question(c.id, "practice")]);
        known.add(c.id);
        fresh++;
      }
    }

    // Unfinished repairs, up to 4 reviews, then one review per two new concepts.
    blocks = [...repairs.map((r) => r.block), ...reviews.slice(0, 4)];
    for (let n = 0, r = 4; n < news.length || r < reviews.length; n += 2, r++) {
      blocks.push(...news.slice(n, n + 2), ...reviews.slice(r, r + 1));
    }
    if (mode.kind === "exam" && (mode.all || !blocks.length)) {
      const used = new Set(blocks.flat().flatMap((i) => (i.kind === "question" ? [i.questionId] : [])));
      const last = new Map(mergeEvents(events, []).flatMap((e) => (e.kind === "answer" ? [[conceptOf(bundle, e), Date.parse(e.at)] as const] : [])));
      const known = inScope.filter((c) => state.get(c.id)!.attempts > 0).sort((a, b) => Number(state.get(b.id)!.state === "shaky") - Number(state.get(a.id)!.state === "shaky") || last.get(a.id)! - last.get(b.id)!);
      blocks.push(...known.map((c) => question(c.id, "review")).filter(([q]) => q?.kind === "question" && !used.has(q.questionId)));
    }
  }

  const budget = mode.kind === "saved" ? Infinity : (mode.kind === "quick" || mode.kind === "exam" ? mode.minutes : DEFAULT_MINUTES) * MINUTE;
  const items: FeedItem[] = [];
  let ms = 0;
  for (const block of blocks) {
    const size = block.reduce((sum, i) => sum + cost(bundle, i), 0);
    if (ms + size > budget) {
      // Never come back empty: take what fits of the first block, and at least one item.
      if (!items.length) {
        for (const item of block) {
          if (items.length && ms + cost(bundle, item) > budget) break;
          items.push(item);
          ms += cost(bundle, item);
        }
      }
      break;
    }
    items.push(...block);
    ms += size;
  }
  return [
    ...items,
    {
      kind: "stop",
      minutes: Math.ceil(ms / MINUTE),
      reels: items.filter((i) => i.kind === "reel").length,
      questions: items.filter((i) => i.kind === "question").length,
    },
  ];
}

export function react(bundle: CourseBundle, events: StudyEvent[], rest: FeedItem[], last: StudyEvent, now: Date): FeedItem[] {
  const conceptId = conceptOf(bundle, last);
  const concept = bundle.concepts.find((c) => c.id === conceptId);
  if (last.kind !== "answer" || last.correct === undefined || !concept) return rest;

  const all = mergeEvents(events, [last]);
  const at = Date.parse(last.at);
  const recent = all.filter(
    (e) => e.eventId !== last.eventId && conceptOf(bundle, e) === concept.id && Date.parse(e.at) <= at && at - Date.parse(e.at) <= SESSION_WINDOW,
  );
  const missed = recent.some((e) => e.kind === "answer" && e.correct === false);
  const isOwn = (item: FeedItem, why: "repair" | "recheck") =>
    item.kind === "reel" ? why === "repair" && item.why === why && bundle.reels.find((r) => r.id === item.reelId)?.conceptId === concept.id
    : item.kind === "question" && why === "recheck" && item.why === why && bundle.questions.find((q) => q.id === item.questionId)?.conceptId === concept.id;

  if (last.correct) {
    // With a miss behind us and no recheck still queued, this answer was the recheck.
    if (!missed || rest.some((i) => isOwn(i, "recheck"))) return rest;
    const kept = rest.filter((i) => !isOwn(i, "repair"));
    return kept.length === rest.length ? rest : retotal(bundle, rest, kept);
  }

  // One repair per concept per session.
  const remedialSeen = recent.some(
    (e) => (e.kind === "reel-open" || e.kind === "reel-finish") && bundle.reels.find((r) => r.id === e.reelId)?.role === "remedial",
  );
  if (missed || remedialSeen || rest.some((i) => isOwn(i, "repair") || isOwn(i, "recheck"))) return rest;

  const { reel, question } = content(bundle, all);
  const state = progress(bundle, all, now);
  const queued = new Set(rest.flatMap((i) => (i.kind === "reel" ? [i.reelId] : [])));
  const prerequisites = concept.prerequisites
    .filter((id) => state.get(id)?.state === "shaky")
    .flatMap((id) => reel(id, "core", "prerequisite"))
    .filter((i) => i.kind === "reel" && !queued.has(i.reelId));
  const remedial = reel(concept.id, "remedial", "repair");
  const repair = remedial.length ? remedial : reel(concept.id, "core", "repair");
  const [recheck] = question(concept.id, "recheck", [last.questionId]);

  // The recheck moves a later copy of the same question forward instead of asking it twice.
  const body = rest.filter((i) => i.kind !== "stop" && !(i.kind === "question" && recheck?.kind === "question" && i.questionId === recheck.questionId));
  if (recheck) body.splice(2, 0, recheck);
  return retotal(bundle, rest, [...prerequisites, ...repair, ...body, ...rest.filter((i) => i.kind === "stop")]);
}

/** The stop item counts the whole session, so shift it by what was added or removed. */
function retotal(bundle: CourseBundle, before: FeedItem[], after: FeedItem[]): FeedItem[] {
  const count = (items: FeedItem[], kind: FeedItem["kind"]) => items.filter((i) => i.kind === kind).length;
  const ms = (items: FeedItem[]) => items.reduce((sum, i) => sum + cost(bundle, i), 0);
  return after.map((i) =>
    i.kind !== "stop" ? i : {
      kind: "stop",
      minutes: Math.max(0, i.minutes + Math.round((ms(after) - ms(before)) / MINUTE)),
      reels: Math.max(0, i.reels + count(after, "reel") - count(before, "reel")),
      questions: Math.max(0, i.questions + count(after, "question") - count(before, "question")),
    },
  );
}

export const learning: Learning = { grade, progress, planSession, react, currentExam, examPlan, mergeEvents };
