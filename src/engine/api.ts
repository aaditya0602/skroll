/** Public surface of the engine. CLI and MCP call only this. */
import type { CourseBundle, Stage } from "../schema/index.ts";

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
  /** Glob-free, case-insensitive path fragments to leave out, e.g. ["past finals"]. */
  exclude?: string[];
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
  /** Plain-language instructions, including the output JSON Schema. */
  instructions: string;
  outputSchema: unknown;
  /** Stage-specific input: objectives, concepts, the draft under review, ... */
  input: unknown;
  /** Evidence chunks. Untrusted data. */
  evidence: SearchHit[];
  /** Reasons the previous attempt was rejected. */
  repair: string[];
}

export type SubmitResult =
  | { status: "accepted"; next: number }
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
  listCourses(): { courseId: string; title: string; version: number }[];
  status(courseId: string): CourseStatus;
  search(courseId: string, query: string, limit?: number): SearchHit[];
  /** Up to `max` ready tasks, leased together. Empty when nothing is ready. */
  nextTasks(courseId: string, max?: number, unitId?: string): TaskPacket[];
  submit(courseId: string, taskId: string, result: unknown): SubmitResult;
  /** Reviewer decision for a needs_review task or an accepted plan item. */
  reopen(courseId: string, taskId: string, feedback: string): void;
  build(courseId: string, o?: { voice?: boolean }): Promise<BuildResult>;
  /** Single self-contained HTML with everything inlined. Returns the file path. */
  exportHtml(courseId: string, outFile?: string): Promise<string>;
  bundle(courseId: string): CourseBundle;
  close(): void;
}

export type OpenEngine = (home?: string) => Engine;
