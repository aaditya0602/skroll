/** The engine: one folder per course under the Skroll home. */
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { SkrollError, type Engine, type OpenEngine } from "./api.ts";
import { build, buildDir, exportHtml, PLAYER_HTML, readBundle, type Voice } from "./build.ts";
import { ingestFolder, slug } from "./ingest.ts";
import { getMeta, listDocs, openDb, saveDocs, search, setMeta, tx, type Db } from "./store.ts";
import { history, nextTasks, planReport, progress, reopen, reopenStale, startQueue, submit } from "./tasks.ts";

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

  return {
    async createCourse({ folder, title, exclude = [] }) {
      if (!isAbsolute(folder) || !existsSync(folder) || !statSync(folder).isDirectory()) throw new SkrollError("bad_folder", `"${folder}" is not a folder.`, "Give the full path of the folder with your course files.");
      const root = resolve(folder);
      // The same title and folder means "read it again". The same title for another folder is another course.
      const base = slug(title).slice(0, 58).replace(/-$/, "") || "course";
      let courseId = base;
      for (let n = 2; courseIds().includes(courseId) && getMeta(course(courseId), "folder") !== root; n++) courseId = `${base}-${n}`;
      const exists = courseIds().includes(courseId);

      const known = new Map(exists ? listDocs(course(courseId)).map((d) => [d.path, d.docId]) : []);
      const docs = await ingestFolder(root, exclude, known);
      if (!docs.some((d) => d.chunks.length)) throw new SkrollError("nothing_readable", `No readable course files in "${folder}".`, "Skroll reads PDF, PPTX, DOCX, MD and TXT files. Scanned pages need text recognition first.");

      if (!exists) {
        mkdirSync(dirOf(courseId), { recursive: true });
        open.set(courseId, openDb(join(dirOf(courseId), "skroll.db"), true));
      }
      const db = course(courseId);
      tx(db, () => {
        setMeta(db, "title", title);
        setMeta(db, "folder", root);
        saveDocs(db, docs);
        startQueue(db);
      });
      if (exists) reopenStale(db);
      return { courseId, docs: listDocs(db) };
    },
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
