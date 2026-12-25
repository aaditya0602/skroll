import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { afterAll } from "vitest";
import { resolveEvidence } from "../../fixtures/demo/replay.ts";
import type { Engine, SubmitResult, TaskPacket } from "../../src/engine/api.ts";
import type { Voice } from "../../src/engine/build.ts";
import { createEngine } from "../../src/engine/index.ts";
import type { ReelDraft, Stage } from "../../src/schema/index.ts";

export const demo = fileURLToPath(new URL("../../fixtures/demo/", import.meta.url));

const cleanups: (() => void)[] = [];
afterAll(() => {
  for (const f of cleanups.reverse()) f();
});

export function tempDir(files: Record<string, string | Uint8Array> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "skroll-test-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  return dir;
}

export const estimateTimeline = (reel: ReelDraft) => {
  let at = 0;
  const beatStarts = reel.scenes.map((s) => s.beats.map(() => (at += 1000) - 1000));
  return { beatStarts, totalMs: at };
};
/** Writes a few bytes instead of speech and counts how often it was asked to. */
export function fakeVoice(): Voice & { spoken: string[] } {
  const spoken: string[] = [];
  return {
    spoken,
    estimateTimeline,
    async narrateReel(reel, outFile) {
      spoken.push(reel.id);
      writeFileSync(outFile, `mp3 of ${reel.id}`);
      return { timeline: estimateTimeline(reel) };
    },
  };
}

export const PLAYER = '<!doctype html><html><head><script type="module">const s = "</body>";</script></head><body><div id="root"></div></body></html>';

export function testEngine(o: { home?: string; now?: () => number; voice?: Voice; player?: string } = {}) {
  const home = o.home ?? tempDir();
  const engine = createEngine({ voice: fakeVoice(), player: join(tempDir({ "index.html": PLAYER }), "index.html"), ...o, home });
  cleanups.push(() => engine.close());
  return { engine, home };
}

export function demoCourse(): string {
  const dir = tempDir();
  cpSync(join(demo, "course"), dir, { recursive: true });
  return dir;
}

/** A hand-written host submission with its evidence pointing at real chunks. `invented` is where a made-up quote claims to be from. */
export function answer(engine: Engine, courseId: string, name: string, invented?: string): any {
  const squash = (s: string) => s.replace(/\s+/g, "");
  return resolveEvidence(JSON.parse(readFileSync(join(demo, "answers", `${name}.json`), "utf8")), (quote) => {
    const hit = engine.search(courseId, quote, 20).find((h) => squash(h.text).includes(squash(quote)));
    if (!hit && !invented) throw new Error(`No chunk holds: ${quote}`);
    return hit?.chunkId ?? invented!;
  });
}
export const answerFor = (engine: Engine, courseId: string, taskId: string) => answer(engine, courseId, taskId.replace(":", "-"));

/** Works through the queue with the demo answers until `until` says stop or nothing is ready. */
export function drive(engine: Engine, courseId: string, until: (p: TaskPacket) => boolean = () => false): TaskPacket[] {
  const done: TaskPacket[] = [];
  for (;;) {
    const [p] = engine.nextTasks(courseId);
    if (!p) return done;
    done.push(p);
    if (until(p)) return done;
    const r: SubmitResult = engine.submit(courseId, p.taskId, answerFor(engine, courseId, p.taskId));
    if (r.status !== "accepted") throw new Error(`${p.taskId}: ${"errors" in r ? r.errors.join("\n") : r.status}`);
  }
}

/** A demo course worked up to (not including) the first task of `stage`, or to the end. */
export async function demoAt(stage?: Stage, o: Parameters<typeof testEngine>[0] = {}) {
  const { engine, home } = testEngine(o);
  const { courseId } = await engine.createCourse({ folder: demoCourse(), title: "Demo" });
  const done = drive(engine, courseId, (p) => p.stage === stage);
  return { engine, home, courseId, packet: done.at(-1)!, done };
}

// ---------------------------------------------------------------- tiny office files and PDFs

export async function zip(files: Record<string, string>): Promise<Uint8Array> {
  const z = new JSZip();
  for (const [path, body] of Object.entries(files)) z.file(path, body);
  return z.generateAsync({ type: "uint8array" });
}

export interface PdfText { text: string; x: number; y: number; size?: number; mono?: boolean }
/** A minimal PDF: 400 x 300 pages of positioned text in Helvetica or Courier. */
export function pdf(pages: PdfText[][]): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
  ];
  for (const page of pages) {
    const body = page.map((t) => `BT /${t.mono ? "F2" : "F1"} ${t.size ?? 10} Tf ${t.x} ${t.y} Td (${t.text.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n");
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents ${objects.length + 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`);
    objects.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}
