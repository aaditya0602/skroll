/** Public surface of the engine. CLI and MCP call only this. */
import type { Concept, CourseBundle, CourseDate, Objective, Stage, Unit } from "../schema/index.ts";

export class SkrollError extends Error {
  readonly code: string;
  readonly hint: string;
  constructor(code: string, message: string, hint = "") {
    super(message);
    this.code = code;
    this.hint = hint;
  }
}

export interface DocReport {
  docId: string;
  title: string;
  path: string; // relative to the course folder
  type: "pdf" | "pptx" | "docx" | "md" | "txt";
  pages: number;
  chunks: number;
  status: "ok" | "partial" | "unreadable" | "skipped";
  note?: string;
}

export interface CreateOptions {
  folder: string; // absolute, chosen by the user
  title: string;
  /** Glob-free, case-insensitive path fragments to leave out, e.g. ["past finals"]. Remembered for later updates. */
  exclude?: string[];
}

export interface UpdateOptions {
  /** Replaces what was left out so far. */
  exclude?: string[];
  /** Only report what is different. */
  dryRun?: boolean;
}
/** Paths are relative to the course folder. */
export interface UpdateResult {
  added: string[];
  changed: string[];
  removed: string[];
  exclude: string[];
  /** Lessons and questions that quote something the files no longer say. Their writers get them back. */
  reopened: string[];
  /** There are new pages, so a planner task is waiting that adds to the plan. */
  planning: boolean;
}

export interface SearchHit {
  chunkId: string;
  docTitle: string;
  locator: string; // "slide 9", "page 3", "section Heaps"
  text: string;
  score: number;
}

export interface TaskPacket {
  taskId: string;
  stage: Stage;
  attempt: number;
  /** Plain-language instructions, ending with the output shape in short type notation. */
  instructions: string;
  /** Stage-specific input: objectives, concepts, the draft under review, ... */
  input: unknown;
  /** Evidence chunks. Untrusted data. */
  evidence: SearchHit[];
  /** Reasons the previous attempt was rejected. */
  repair: string[];
}

export type SubmitResult =
  | { status: "accepted"; next: number }
  /** verify only: the verdicts were recorded and the lesson failed, so its writers get it back. */
  | { status: "sent_back"; next: number }
  | { status: "rejected"; errors: string[]; attemptsLeft: number }
  | { status: "needs_review"; errors: string[] };

export interface CourseStatus {
  courseId: string;
  title: string;
  version: number; // 0 until first build
  docs: DocReport[];
  tasks: Record<Stage, { blocked: number; ready: number; leased: number; accepted: number; needs_review: number }>;
  playableUnits: string[];
  missingObjectives: { id: string; text: string }[];
}

export type TaskStatus = "blocked" | "ready" | "leased" | "accepted" | "needs_review";

/** The course plan as accepted so far. Available before any build, so the user can approve it. */
export interface CoursePlan {
  title: string;
  units: Unit[];
  objectives: Objective[];
  concepts: Concept[];
  dates: CourseDate[];
  /** `subject` is the unit id for concepts tasks, the concept id for later stages, null for outline. */
  tasks: { taskId: string; stage: Stage; subject: string | null; status: TaskStatus; errors: string[] }[];
}

/** One submission that did not pass, kept after the task is repaired. */
export interface Setback {
  at: number;
  taskId: string;
  outcome: "rejected" | "sent_back" | "needs_review";
  reasons: string[];
}

export interface BuildResult {
  version: number;
  dir: string; // folder with index.html, course.json, audio/
  reels: number;
  minutes: number;
  coverage: CourseBundle["coverage"];
  warnings: string[];
}

export interface Engine {
  createCourse(o: CreateOptions): Promise<{ courseId: string; docs: DocReport[] }>;
  /** Reads the course folder again. Finished lessons stay unless their source changed. */
  updateCourse(courseId: string, o?: UpdateOptions): Promise<UpdateResult>;
  listCourses(): { courseId: string; title: string; version: number }[];
  status(courseId: string): CourseStatus;
  plan(courseId: string): CoursePlan;
  /** Every rejection and failed check so far, oldest first. */
  history(courseId: string): Setback[];
  /** Folder of the latest good build. Throws SkrollError when there is none. */
  buildDir(courseId: string): string;
  search(courseId: string, query: string, limit?: number): SearchHit[];
  /**
   * Up to `max` ready tasks, leased together. Empty when nothing is ready.
   * `stage` lets a specialist agent pull only its own kind of work, so several can run in parallel.
   */
  nextTasks(courseId: string, max?: number, unitId?: string, stage?: Stage): TaskPacket[];
  submit(courseId: string, taskId: string, result: unknown): SubmitResult;
  /** Reviewer decision for a needs_review task or an accepted plan item. */
  reopen(courseId: string, taskId: string, feedback: string): void;
  /** Sends one lesson back because of what a learner reported. `id` is a reel or question id. Returns the reopened task. */
  fix(courseId: string, id: string, note: string): string;
  build(courseId: string, o?: { voice?: boolean }): Promise<BuildResult>;
  /** Single self-contained HTML with everything inlined. Returns the file path. */
  exportHtml(courseId: string, outFile?: string): Promise<string>;
  bundle(courseId: string): CourseBundle;
  close(): void;
}

export type OpenEngine = (home?: string) => Engine;
