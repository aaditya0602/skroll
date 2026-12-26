/** Contract between the learning rules and the player. Pure functions, no clock or storage access. */
import type { CourseBundle, Exam, Question, StudyEvent } from "../schema/index.ts";

/** What a learner submits, by question type. */
export type Answer =
  | { type: "mcq"; choiceId: string }
  | { type: "multi"; choiceIds: string[] }
  | { type: "truefalse"; value: boolean }
  | { type: "order"; ids: string[] }
  | { type: "numeric"; value: number }
  | { type: "output"; value: string }
  | { type: "match"; pairs: Record<string, string> }; // left pair id -> chosen right pair id

export interface Grade {
  correct: boolean;
  /** Set when a wrong option names the belief behind it. */
  misconception?: string;
  choiceId?: string;
}

/** Watching never raises this above "seen". Only answers do. */
export type ConceptState = "new" | "seen" | "practicing" | "recalled" | "shaky";

export interface ConceptProgress {
  conceptId: string;
  state: ConceptState;
  attempts: number;
  correct: number;
  /** Consecutive successful spaced recalls. */
  streak: number;
  /** ISO time, or null when nothing is scheduled. */
  dueAt: string | null;
  misconceptions: string[];
  /** Prerequisites that are shaky or new. */
  weakPrerequisites: string[];
}

export type SessionMode =
  | { kind: "continue" }
  | { kind: "quick"; minutes: 5 | 10 | 15 }
  | { kind: "weak" }
  | { kind: "unit"; unitId: string }
  /** Lessons the learner picked out, each with a question. */
  | { kind: "saved"; reelIds: string[] }
  /** `fresh`: how many new concepts at most. `all`: go over everything known, due or not. */
  | { kind: "exam"; unitIds: string[]; minutes: number; fresh: number; all: boolean };

/** Concept ids by what they need that day. */
export interface ExamDay { date: string; fresh: string[]; repairs: string[]; reviews: string[]; ms: number }
export interface ExamPlan {
  /** Whole days until the exam: 0 on the day itself, negative after it. */
  daysLeft: number;
  /** From today to the day before the exam. */
  days: ExamDay[];
  /** New concepts that do not fit into the time given. */
  leftOver: string[];
  /** Minutes a day that would fit everything, or null when no sensible amount would. */
  minutesNeeded: number | null;
  minutesToday: number;
  scope: string[];
}

export type FeedItem =
  | { kind: "reel"; reelId: string; why: "new" | "review" | "repair" | "prerequisite" }
  | { kind: "question"; questionId: string; why: "practice" | "review" | "recheck" }
  | { kind: "stop"; minutes: number; reels: number; questions: number };

export interface Learning {
  grade(q: Question, a: Answer): Grade;
  progress(bundle: CourseBundle, events: StudyEvent[], now: Date): Map<string, ConceptProgress>;
  /** Ends with exactly one "stop" item. Never recommends a concept before its prerequisites. */
  planSession(bundle: CourseBundle, events: StudyEvent[], mode: SessionMode, now: Date): FeedItem[];
  /** After an answer mid-session: returns the remaining queue, changed only if the answer calls for it. */
  react(bundle: CourseBundle, events: StudyEvent[], rest: FeedItem[], last: StudyEvent, now: Date): FeedItem[];
  currentExam(bundle: CourseBundle, events: StudyEvent[]): Exam | null;
  examPlan(bundle: CourseBundle, events: StudyEvent[], exam: Exam, now: Date): ExamPlan;
  /** Union by eventId, sorted by time. */
  mergeEvents(a: StudyEvent[], b: StudyEvent[]): StudyEvent[];
}
