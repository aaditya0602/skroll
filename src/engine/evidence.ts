/** Picks which chunks go into a task packet. Small packets, but never missing what the author has to cite. */
import type { Concept, EvidenceRef, Objective } from "../schema/index.ts";
import type { SearchHit } from "./api.ts";
import { docChunks, getChunk, listDocs, search, type ChunkRow, type Db } from "./store.ts";

const LESSON_CHARS = 14_000;
const PLANNER_CHARS = 24_000;
const LISTING_CHARS = 30_000;

/** Fills up to `cap` characters in order of priority, skipping repeats and slides that a later build-up slide contains. */
function pack(db: Db, ids: Iterable<string>, cap: number): SearchHit[] {
  const out: SearchHit[] = [];
  const bodies: string[] = [];
  let size = 0;
  for (const id of ids) {
    if (out.some((h) => h.chunkId === id)) continue;
    const c = getChunk(db, id);
    if (!c) continue;
    const body = c.text.replace(/\s+/g, "");
    if (size + c.text.length > cap || bodies.some((b) => b.includes(body))) continue;
    size += c.text.length;
    bodies.push(body);
    out.push(toHit(c));
  }
  return out;
}
const toHit = ({ chunkId, docTitle, locator, text, score }: ChunkRow): SearchHit => ({ chunkId, docTitle, locator, text, score });

function neighbours(db: Db, ids: string[]): string[] {
  return ids.flatMap((id) => {
    const c = getChunk(db, id);
    return c ? docChunks(db, c.docId).filter((n) => Math.abs(n.ord - c.ord) === 1).map((n) => n.chunkId) : [];
  });
}

/** Every { chunkId, quote } anywhere inside a result. */
export function citations(value: unknown): EvidenceRef[] {
  if (!value || typeof value !== "object") return [];
  if ("chunkId" in value && "quote" in value) return [value as EvidenceRef];
  return Object.values(value).flatMap(citations);
}
const citedIds = (value: unknown) => [...new Set(citations(value).map((c) => c.chunkId))];

// ---------------------------------------------------------------- per stage

const SYLLABUS_NAME = /syllab|schedule|outline|objectives|introduction|course.?(info|overview|description|polic|plan)/i;
const SYLLABUS_WORDS = [/grading/i, /office hours/i, /prerequisite/i, /learning (objective|outcome|goal)/i, /by the end of (this|the)/i, /textbook/i, /course (objective|description|overview|goal|schedule)/i, /you (will|should) be able to/i, /topics covered/i];

/** The syllabus if there is one, then any page that states learning goals. */
export function outlineEvidence(db: Db): SearchHit[] {
  const ranked = listDocs(db)
    .map((d) => {
      const chunks = docChunks(db, d.docId);
      const opening = chunks.slice(0, 4).map((c) => c.text).join("\n");
      return { chunks, score: (SYLLABUS_NAME.test(d.path) ? 3 : 0) + SYLLABUS_WORDS.filter((w) => w.test(opening)).length };
    })
    .filter((d) => d.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const goals = search(db, "learning objectives goals outcomes", 6);
  return pack(db, [...ranked.flatMap((d) => d.chunks), ...goals].map((c) => c.chunkId), PLANNER_CHARS);
}

/** What the planner reads when files were added or changed: only the pages that are new. */
export const newEvidence = (db: Db, chunkIds: string[]): SearchHit[] => pack(db, chunkIds, PLANNER_CHARS);

/** All documents with their page titles. A page's chunkId is docId + "#" + key. */
export function documentListing(db: Db, only?: Set<string>) {
  let budget = LISTING_CHARS;
  return listDocs(db)
    .filter((d) => d.chunks > 0 && (!only || only.has(d.docId)))
    .map((d) => {
      const chunks = docChunks(db, d.docId);
      const pages = chunks.filter((c, i) => c.title && c.title !== chunks[i - 1]?.title).map((c) => `${c.chunkId.slice(d.docId.length + 1)}: ${c.title}`);
      budget -= pages.join("").length + 100;
      return { docId: d.docId, title: d.title, pageCount: d.pages, ...(budget > 0 ? { pages } : { note: "page titles left out for length" }) };
    });
}

/** Cited pages first, then the best hits for each objective in turn, so no objective is crowded out. */
export function unitEvidence(db: Db, objectives: Objective[]): SearchHit[] {
  const cited = citedIds(objectives);
  const hits = objectives.map((o) => search(db, o.text, 8).map((h) => h.chunkId));
  const interleaved = Array.from({ length: 8 }, (_, rank) => hits.flatMap((h) => h[rank] ?? [])).flat();
  return pack(db, [...cited, ...interleaved, ...neighbours(db, cited)], PLANNER_CHARS);
}

export function lessonEvidence(db: Db, concept: Concept, reel?: unknown): SearchHit[] {
  const cited = [...new Set([...citedIds(reel), ...citedIds(concept)])];
  const hits = search(db, `${concept.title} ${concept.summary}`, 8).map((h) => h.chunkId);
  return pack(db, [...cited, ...neighbours(db, citedIds(concept)), ...hits], LESSON_CHARS);
}

/** Exactly what was cited, all of it: a checker without the source cannot check. */
export const citedEvidence = (db: Db, results: unknown): SearchHit[] => citedIds(results).flatMap((id) => getChunk(db, id) ?? []).map(toHit);
