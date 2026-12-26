/** The engine: one folder per course under the Skroll home. */
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { SkrollError, type Engine, type OpenEngine, type UpdateOptions, type UpdateResult } from "./api.ts";
import { build, buildDir, exportHtml, PLAYER_HTML, readBundle, type Voice } from "./build.ts";
import { ingestFolder, slug } from "./ingest.ts";
import { allChunks, docHashes, getMeta, listDocs, openDb, saveDocs, search, setMeta, tx, type Db } from "./store.ts";
import { fix, history, nextTasks, planMore, planReport, progress, reopen, reopenStale, startQueue, submit } from "./tasks.ts";

export const openEngine: OpenEngine = (home) => createEngine({ home });

/** `now`, `voice` and `player` exist so tests can replace the clock, the speech model and the built player. */
export function createEngine(o: { home?: string; now?: () => number; voice?: Voice; player?: string } = {}): Engine {
  const home = resolve(o.home ?? (process.env.SKROLL_HOME || join(homedir(), ".skroll")));
  const now = o.now ?? Date.now;
  const open = new Map<string, Db>();
  const dirOf = (courseId: string) => join(home, courseId);

  /** Ids come from a model or a command line, so only a plain name of an existing course is accepted. */
  const course = (courseId: string): Db => {
    let db = open.get(courseId);
    if (!db) {
      const file = join(dirOf(courseId), "skroll.db");
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(courseId) || !existsSync(file)) throw new SkrollError("unknown_course", `There is no course "${courseId}".`, "List the courses to see their ids, or create one from a folder.");
      db = openDb(file);
      open.set(courseId, db);
    }
    return db;
  };
  const courseIds = () => (existsSync(home) ? readdirSync(home).filter((id) => existsSync(join(home, id, "skroll.db"))).sort() : []);
  const version = (db: Db) => Number(getMeta(db, "version") ?? 0);

  async function update(courseId: string, { exclude, dryRun = false }: UpdateOptions = {}): Promise<UpdateResult> {
    const db = course(courseId);
    const root = getMeta(db, "folder")!;
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new SkrollError("bad_folder", `The course folder "${root}" is gone.`, "Put it back, or create a new course from the new folder.");
    const saved = getMeta(db, "exclude");
    const skip = (exclude ?? (JSON.parse(saved ?? "[]") as string[])).filter((e) => e.trim());

    const before = docHashes(db), old = listDocs(db);
    const docs = await ingestFolder(root, skip, new Map(old.map((d) => [d.path, d.docId])));
    // A file that is open elsewhere or still syncing must not look like a file whose content is gone.
    const locked = docs.find((d) => d.status === "unreadable" && old.some((o) => o.path === d.path && o.chunks));
    if (locked) throw new SkrollError("unreadable", `"${locked.path}" could be read before and cannot be read now. ${locked.note ?? ""}`, "Close it or wait for it to sync, then update again. Nothing was changed.");
    if (!docs.some((d) => d.chunks.length)) throw new SkrollError("nothing_readable", `No readable course files in "${root}".`, "Nothing was changed.");
    const known = docs.filter((d) => d.status !== "skipped");
    const result = {
      added: known.filter((d) => !before.has(d.path)).map((d) => d.path),
      changed: known.filter((d) => before.has(d.path) && before.get(d.path) !== d.sha256).map((d) => d.path),
      removed: [...before.keys()].filter((path) => !known.some((d) => d.path === path)),
      exclude: skip,
    };
    if (!exclude && saved === undefined && !dryRun && result.added.length) throw new SkrollError("exclude_unknown", `This course was made before Skroll remembered which files to leave out, and there are files it does not have: ${result.added.join(", ")}`, "Say what to leave out, or give an empty text to add them all. Nothing was changed.");
    const squash = (s: string) => s.replace(/\s+/g, "");
    const had = new Set(allChunks(db).map((c) => squash(c.text)));
    // Compared by content, so a renamed file or a slide that moved is not news.
    const fresh = docs.flatMap((d) => d.chunks).filter((c) => !had.has(squash(c.text))).map((c) => c.id);
    if (dryRun) return { ...result, reopened: [], planning: fresh.length > 0 };
    tx(db, () => {
      if (exclude) setMeta(db, "exclude", JSON.stringify(skip));
      saveDocs(db, docs);
    });
    return { ...result, reopened: reopenStale(db), planning: planMore(db, fresh) };
  }

  return {
    async createCourse({ folder, title, exclude }) {
      if (!isAbsolute(folder) || !existsSync(folder) || !statSync(folder).isDirectory()) throw new SkrollError("bad_folder", `"${folder}" is not a folder.`, "Give the full path of the folder with your course files.");
      const root = resolve(folder);
      // The same title and folder means "read it again". The same title for another folder is another course.
      const base = slug(title).slice(0, 58).replace(/-$/, "") || "course";
      let courseId = base;
      for (let n = 2; courseIds().includes(courseId) && getMeta(course(courseId), "folder") !== root; n++) courseId = `${base}-${n}`;
      const exists = courseIds().includes(courseId);

      if (exists) {
        await update(courseId, { exclude });
        setMeta(course(courseId), "title", title);
        return { courseId, docs: listDocs(course(courseId)) };
      }

      const docs = await ingestFolder(root, exclude ?? [], new Map());
      if (!docs.some((d) => d.chunks.length)) throw new SkrollError("nothing_readable", `No readable course files in "${folder}".`, "Skroll reads PDF, PPTX, DOCX, MD and TXT files. Scanned pages need text recognition first.");

      mkdirSync(dirOf(courseId), { recursive: true });
      open.set(courseId, openDb(join(dirOf(courseId), "skroll.db"), true));
      const db = course(courseId);
      tx(db, () => {
        setMeta(db, "title", title);
        setMeta(db, "folder", root);
        setMeta(db, "exclude", JSON.stringify(exclude ?? []));
        saveDocs(db, docs);
        startQueue(db);
      });
      return { courseId, docs: listDocs(db) };
    },
    updateCourse: update,
    listCourses: () => courseIds().map((courseId) => ({ courseId, title: getMeta(course(courseId), "title") ?? courseId, version: version(course(courseId)) })),
    status: (courseId) => {
      const db = course(courseId);
      return { courseId, title: getMeta(db, "title")!, version: version(db), docs: listDocs(db), ...progress(db, now()) };
    },
    plan: (courseId) => planReport(course(courseId), now(), getMeta(course(courseId), "title")!),
    history: (courseId) => history(course(courseId)),
    buildDir: (courseId) => buildDir(course(courseId), dirOf(courseId)),
    search: (courseId, query, limit) => search(course(courseId), query, limit),
    nextTasks: (courseId, max, unitId, stage) => nextTasks(course(courseId), now(), max, unitId, stage),
    submit: (courseId, taskId, result) => submit(course(courseId), now(), taskId, result),
    reopen: (courseId, taskId, feedback) => reopen(course(courseId), taskId, feedback),
    fix: (courseId, id, note) => fix(course(courseId), id, note),
    async build(courseId, { voice: wanted = true } = {}) {
      const db = course(courseId);
      const voice: Voice = o.voice ?? (await import("../voice/index.ts"));
      return build(db, dirOf(courseId), courseId, { voice: wanted ? voice : null, estimate: voice.estimateTimeline, player: o.player ?? PLAYER_HTML, now: now() });
    },
    exportHtml: async (courseId, outFile) => exportHtml(buildDir(course(courseId), dirOf(courseId)), courseId, outFile),
    bundle: (courseId) => readBundle(buildDir(course(courseId), dirOf(courseId))),
    close() {
      for (const db of open.values()) db.close();
      open.clear();
    },
  };
}
