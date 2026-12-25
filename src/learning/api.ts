/** Contract between the learning rules and the player. Pure functions, no clock or storage access. */
import type { CourseBundle, Question, StudyEvent } from "../schema/index.ts";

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
  | { kind: "unit"; unitId: string };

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
  /** Union by eventId, sorted by time. */
  mergeEvents(a: StudyEvent[], b: StudyEvent[]): StudyEvent[];
}
