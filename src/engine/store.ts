/** One SQLite file per course: documents, searchable chunks, tasks and a little metadata. */
import { DatabaseSync } from "node:sqlite";
import type { DocReport, SearchHit } from "./api.ts";
import type { ParsedDoc } from "./ingest.ts";

export type Db = DatabaseSync;

const TASK_COLUMNS = `
    id TEXT PRIMARY KEY, stage TEXT NOT NULL, unit_id TEXT, concept_id TEXT,
    unit_ord INTEGER NOT NULL, concept_ord INTEGER NOT NULL,
    state TEXT NOT NULL DEFAULT 'blocked', lease_until INTEGER NOT NULL DEFAULT 0,
    failures INTEGER NOT NULL DEFAULT 0, rounds INTEGER NOT NULL DEFAULT 0,
    errors TEXT NOT NULL DEFAULT '[]', draft TEXT, result TEXT`;

/** old_tasks: tasks as they were before something was reopened, so finished work can be reused and built until its replacement passes. */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS docs (
    id TEXT PRIMARY KEY, ord INTEGER NOT NULL, path TEXT NOT NULL UNIQUE, title TEXT NOT NULL, type TEXT NOT NULL,
    pages INTEGER NOT NULL, status TEXT NOT NULL, note TEXT, sha256 TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS chunks (
    id TEXT PRIMARY KEY, doc_id TEXT NOT NULL, ord INTEGER NOT NULL, locator TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS chunks_by_doc ON chunks (doc_id, ord);
  CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(id UNINDEXED, title, text, tokenize = 'porter unicode61');
  CREATE TABLE IF NOT EXISTS tasks (${TASK_COLUMNS});
  CREATE TABLE IF NOT EXISTS old_tasks (${TASK_COLUMNS});
  CREATE TABLE IF NOT EXISTS log (at INTEGER NOT NULL, task_id TEXT NOT NULL, outcome TEXT NOT NULL, reasons TEXT NOT NULL);
`;

/** Other processes work on the same file, so every connection waits for locks instead of failing. */
export function openDb(file: string, create = false): Db {
  const db = new DatabaseSync(file, { timeout: 30_000 });
  if (create) db.exec("PRAGMA journal_mode = WAL");
  db.exec(SCHEMA); // adds tables that courses made by an older version lack
  return db;
}

/** Takes the write lock up front, so what `fn` reads cannot change before it writes. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export const getMeta = (db: Db, key: string) => (db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined)?.value;
export const setMeta = (db: Db, key: string, value: string) => void db.prepare("INSERT OR REPLACE INTO meta VALUES (?, ?)").run(key, value);

export function saveDocs(db: Db, docs: ParsedDoc[]): void {
  db.exec("DELETE FROM docs; DELETE FROM chunks; DELETE FROM chunks_fts;");
  const addDoc = db.prepare("INSERT INTO docs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const addChunk = db.prepare("INSERT INTO chunks VALUES (?, ?, ?, ?, ?, ?)");
  const addFts = db.prepare("INSERT INTO chunks_fts VALUES (?, ?, ?)");
  docs.forEach((d, i) => {
    addDoc.run(d.docId, i, d.path, d.title, d.type, d.pages, d.status, d.note ?? null, d.sha256);
    for (const c of d.chunks) {
      addChunk.run(c.id, d.docId, c.ord, c.locator, c.title, c.text);
      addFts.run(c.id, `${d.title} ${c.title}`, c.text);
    }
  });
}

export const allChunks = (db: Db) => db.prepare("SELECT id, doc_id AS docId, ord, text FROM chunks ORDER BY rowid").all() as unknown as { id: string; docId: string; ord: number; text: string }[];
export const docHashes = (db: Db) => new Map((db.prepare("SELECT path, sha256 FROM docs WHERE status <> 'skipped'").all() as { path: string; sha256: string }[]).map((d) => [d.path, d.sha256]));

export function listDocs(db: Db): DocReport[] {
  const rows = db.prepare("SELECT d.*, (SELECT count(*) FROM chunks c WHERE c.doc_id = d.id) AS chunks FROM docs d ORDER BY ord").all() as Record<string, never>[];
  return rows.map((r) => ({ docId: r.id!, title: r.title!, path: r.path!, type: r.type!, pages: r.pages!, chunks: r.chunks!, status: r.status!, ...(r.note ? { note: r.note } : {}) }));
}

export interface ChunkRow extends SearchHit {
  docId: string;
  ord: number;
  title: string;
}
const CHUNK = "SELECT c.id AS chunkId, d.title AS docTitle, c.locator, c.text, 0 AS score, c.doc_id AS docId, c.ord, c.title FROM chunks c JOIN docs d ON d.id = c.doc_id";

export const getChunk = (db: Db, id: string) => db.prepare(`${CHUNK} WHERE c.id = ?`).get(id) as unknown as ChunkRow | undefined;
export const docChunks = (db: Db, docId: string) => db.prepare(`${CHUNK} WHERE c.doc_id = ? ORDER BY c.ord`).all(docId) as unknown as ChunkRow[];

export function search(db: Db, query: string, limit = 8): SearchHit[] {
  // Every word becomes a quoted string, so nothing the caller types is read as FTS syntax.
  const words = [...new Set(query.match(/[\p{L}\p{N}_]+/gu) ?? [])].slice(0, 40).filter((w) => /[\p{L}\p{N}]/u.test(w)).map((w) => `"${w}"`);
  if (!words.length) return [];
  const find = db.prepare(`
    SELECT c.id AS chunkId, d.title AS docTitle, c.locator, c.text, -bm25(chunks_fts, 0, 4, 1) AS score
    FROM chunks_fts JOIN chunks c ON c.id = chunks_fts.id JOIN docs d ON d.id = c.doc_id
    WHERE chunks_fts MATCH ? ORDER BY score DESC, d.ord, c.ord LIMIT ?`);
  const n = Math.max(1, Math.min(50, Math.trunc(limit) || 8));
  const hits = find.all(words.join(" "), n);
  return (hits.length ? hits : find.all(words.join(" OR "), n)) as unknown as SearchHit[];
}
