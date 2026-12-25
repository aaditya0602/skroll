/** What the screens share: the course, the learner's events and preferences. */
import { createContext, useContext } from "react";
import type { ConceptProgress, FeedItem, SessionMode } from "../learning/api.ts";
import type { CourseBundle, EvidenceRef, StudyEvent } from "../schema/index.ts";
import type { Look } from "./look.ts";
import { lookFor } from "./look.ts";
import type { Source } from "./source.ts";
import type { Storage } from "./storage.ts";

export interface Settings { captionScale: number; muted: boolean; fast: boolean; reduced: boolean | null }
export type Note = Partial<Pick<StudyEvent, "conceptId" | "reelId" | "questionId" | "correct" | "choiceId" | "confidence" | "note">>;

export interface AppState {
  source: Source;
  bundle: CourseBundle;
  events: StudyEvent[];
  progress: Map<string, ConceptProgress>;
  saved: string[];
  storage: Storage;
  settings: Settings;
  reduced: boolean;
  set(s: Partial<Settings>): void;
  record(kind: StudyEvent["kind"], note: Note): StudyEvent;
  start(mode: SessionMode): void;
  openReel(reelId: string): void;
  go(screen: Screen): void;
  importEvents(events: StudyEvent[]): Promise<void>;
  erase(): Promise<void>;
}
export type Screen = "home" | "feed" | "map" | "settings";
export interface Session { items: FeedItem[]; index: number; mode: SessionMode | null; answers: Record<number, Answered> }
export interface Answered { answer: import("../learning/api.ts").Answer; grade: import("../learning/api.ts").Grade }

export const AppContext = createContext<AppState | null>(null);
export const useApp = () => useContext(AppContext)!;

export function savedReels(events: StudyEvent[]): string[] {
  const on = new Set<string>();
  for (const e of events) {
    if (!e.reelId) continue;
    if (e.kind === "bookmark") on.add(e.reelId);
    if (e.kind === "unbookmark") on.delete(e.reelId);
  }
  return [...on].reverse();
}

export const reelLook = (b: CourseBundle, reelId: string): Look => {
  const i = b.reels.findIndex((r) => r.id === reelId);
  return lookFor(b.reels[i]?.theme ?? "notebook", Math.floor(i / 3));
};

/** Questions borrow the look their neighbours are not using. */
export function itemLook(b: CourseBundle, items: FeedItem[], i: number): Look {
  const at = (n: number): string | undefined => { const it = items[n]; return it?.kind === "reel" ? b.reels.find((r) => r.id === it.reelId)?.theme : undefined; };
  const item = items[i]!;
  if (item.kind === "reel") return reelLook(b, item.reelId);
  const order = (["nightboard", "notebook", "poster"] as const).map((_, n, all) => all[(n + i) % 3]!);
  // Runs of questions alternate, because the order rotates with the position.
  return lookFor(order.find((t) => t !== at(i - 1) && t !== at(i + 1)) ?? order[0]!, i);
}

export function sourceLine(b: CourseBundle, e: EvidenceRef) {
  const s = b.sources.find((x) => x.chunkId === e.chunkId);
  return s ? `${s.docTitle}, ${s.locator}` : "Course material";
}
export const minutes = (ms: number) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} seconds` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`; };
