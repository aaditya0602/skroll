import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { networkInterfaces } from "node:os";
import { join, resolve } from "node:path";
import { text as readAll } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { type CoursePlan, type CourseStatus, type DocReport, type Engine, SkrollError } from "../engine/api.ts";
import { STAGES, type Stage } from "../schema/index.ts";
import { doctor } from "./doctor.ts";
import { serve } from "./serve.ts";
import { renderVideo } from "../video/render.ts";
import { describeError } from "./workspace.ts";

export interface Deps {
  openEngine: () => Promise<Engine> | Engine;
  out?: (s: string) => void;
  err?: (s: string) => void;
  stdin?: () => Promise<string>;
  home?: string;
  onServe?: (server: Server) => void;
}

const USAGE = `skroll <command>
  create <folder> --title <t> [--exclude <text>]...
  update <course> [--dry-run] [--exclude <text>]...
  list
  status <course>
  plan <course>
  history <course>
  search <course> <query>
  next <course> [--max n] [--unit id] [--stage ${STAGES.join("|")}] [--out file]
  submit <course> <taskId> <file.json|->
  reopen <course> <taskId> <feedback>
  fix <course> <reelId|questionId> <what is wrong>
  build <course> [--no-voice]
  export <course> [--out file.html]
  video <course> <reelId> [--out file.mp4]
  open <course> [--lan] [--port n]
  doctor
Add --json for machine-readable output.`;

const usage = (message: string) => new SkrollError("usage", message, USAGE);

const docLines = (docs: DocReport[]) =>
  docs.map((d) => `  [${d.status}] ${d.path} (${d.pages} pages, ${d.chunks} chunks)${d.note ? ` - ${d.note}` : ""}`);

function statusText(s: CourseStatus): string {
  return [
    `${s.title} (${s.courseId}), version ${s.version || "not built"}`,
    "Documents:",
    ...docLines(s.docs),
    "Tasks:",
    ...Object.entries(s.tasks).map(([stage, c]) => `  ${stage}: ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(", ")}`),
    `Playable units: ${s.playableUnits.join(", ") || "none"}`,
    ...(s.missingObjectives.length ? ["Missing objectives:", ...s.missingObjectives.map((o) => `  ${o.id}: ${o.text}`)] : []),
  ].join("\n");
}

function planText(p: CoursePlan): string {
  const task = (stage: Stage, subject: string | null) => {
    const t = p.tasks.find((t) => t.stage === stage && t.subject === subject);
    return t ? ` [task ${t.taskId}: ${t.status}]` : "";
  };
  const lines = [`${p.title}${task("outline", null)}`];
  for (const u of [...p.units].sort((a, b) => a.order - b.order)) {
    lines.push("", `${u.id}: ${u.title}${task("concepts", u.id)}`, "  Objectives:");
    for (const o of p.objectives.filter((o) => o.unitId === u.id)) lines.push(`    ${o.id} [${o.status}] ${o.text}`);
    lines.push("  Concepts:");
    const concepts = p.concepts.filter((c) => c.unitId === u.id);
    for (const c of concepts) {
      lines.push(`    ${c.id}: ${c.title}${c.prerequisites.length ? ` (after: ${c.prerequisites.join(", ")})` : ""}`);
    }
    if (!concepts.length) lines.push("    none yet");
  }
  const missing = p.objectives.filter((o) => o.status === "missing");
  if (missing.length) lines.push("", "Missing objectives (no teaching material found):", ...missing.map((o) => `  ${o.id}: ${o.text}`));
  if (p.dates.length) lines.push("", "Dates found in the files:", ...p.dates.map((d) => `  ${d.date}  ${d.label} (${d.kind})`));
  const review = p.tasks.filter((t) => t.status === "needs_review");
  if (review.length) lines.push("", "Needs review:", ...review.map((t) => `  ${t.taskId}: ${t.errors.join("; ")}`));
  return lines.join("\n");
}

function lanAddresses(): string[] {
  const all = Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((i) => i.family === "IPv4" && !i.internal);
  return all.map((i) => i.address);
}

export async function run(argv: string[], deps: Deps): Promise<number> {
  const out = deps.out ?? ((s: string) => console.log(s));
  const err = deps.err ?? ((s: string) => console.error(s));
  let json = argv.includes("--json");
  let engine: Engine | undefined;
  try {
    const { values: o, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        title: { type: "string" },
        exclude: { type: "string", multiple: true },
        max: { type: "string" },
        unit: { type: "string" },
        stage: { type: "string" },
        out: { type: "string" },
        port: { type: "string" },
        "no-voice": { type: "boolean" },
        "dry-run": { type: "boolean" },
        lan: { type: "boolean" },
        json: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    json = !!o.json;
    const [command, ...args] = positionals;
    if (o.help) return out(USAGE), 0;
    if (!command) throw usage("No command given.");

    const need = (n: number) => {
      if (args.length !== n) throw usage(`"${command}" takes ${n} argument${n === 1 ? "" : "s"}, got ${args.length}.`);
      return args as [string, string, string];
    };
    const int = (value: string | undefined, name: string) => {
      if (value === undefined) return undefined;
      if (!/^\d+$/.test(value)) throw usage(`--${name} must be a whole number.`);
      return Number(value);
    };
    const print = (data: unknown, human: string) => out(json ? JSON.stringify(data, null, 2) : human);
    const open = async () => (engine = await deps.openEngine());

    switch (command) {
      case "doctor": {
        need(0);
        const checks = doctor(deps.home);
        print(checks, checks.map((c) => `${c.ok ? "ok  " : c.required ? "FAIL" : "warn"}  ${c.name}: ${c.detail}`).join("\n"));
        return checks.some((c) => c.required && !c.ok) ? 1 : 0;
      }
      case "create": {
        const [folder] = need(1);
        if (!o.title) throw usage("create needs --title.");
        const r = await (await open()).createCourse({ folder: resolve(folder), title: o.title, exclude: o.exclude });
        print(r, [`Created ${r.courseId}`, ...docLines(r.docs)].join("\n"));
        return 0;
      }
      case "update": {
        const [course] = need(1);
        const dryRun = !!o["dry-run"];
        const r = await (await open()).updateCourse(course, { exclude: o.exclude, dryRun });
        const list = (label: string, items: string[]) => (items.length ? [`${label}:`, ...items.map((i) => `  ${i}`)] : []);
        print(r, [
          ...(dryRun ? ["Nothing was changed. An update would find:"] : []),
          ...list("Added", r.added), ...list("Changed", r.changed), ...list("Removed", r.removed),
          ...(r.added.length + r.changed.length + r.removed.length ? [] : ["The files are the same as before."]),
          ...list("Left out", r.exclude),
          ...list("Lessons sent back, because their source changed", r.reopened),
          ...(r.planning ? [dryRun ? "There are new pages to plan." : "New pages: a planner task is ready."] : []),
        ].join("\n"));
        return 0;
      }
      case "fix": {
        const [course, id, note] = need(3);
        const task = (await open()).fix(course, id, note);
        print({ reopened: task }, `Reopened ${task}. The current version stays in the course until a new one passes its check.`);
        return 0;
      }
      case "list": {
        need(0);
        const list = (await open()).listCourses();
        print(list, list.map((c) => `${c.courseId}  v${c.version}  ${c.title}`).join("\n") || "No courses yet.");
        return 0;
      }
      case "status": {
        const [course] = need(1);
        const s = (await open()).status(course);
        print(s, statusText(s));
        return 0;
      }
      case "plan": {
        const [course] = need(1);
        const plan = (await open()).plan(course);
        print(plan, planText(plan));
        return 0;
      }
      case "history": {
        const [course] = need(1);
        const past = (await open()).history(course);
        print(past, past.map((h) => [`${h.outcome}  ${h.taskId}`, ...h.reasons.map((r) => `  ${r}`)].join("\n")).join("\n") || "Nothing has been rejected or sent back.");
        return 0;
      }
      case "search": {
        const [course, query] = need(2);
        const hits = (await open()).search(course, query);
        print(hits, hits.map((h) => `${h.docTitle}, ${h.locator} [${h.chunkId}]\n  ${h.text}`).join("\n") || "No matches.");
        return 0;
      }
      case "next": {
        const [course] = need(1);
        const max = int(o.max, "max");
        const stage = o.stage as Stage | undefined;
        if (stage && !STAGES.includes(stage)) throw usage(`--stage must be one of ${STAGES.join(", ")}.`);
        const packets = (await open()).nextTasks(course, max, o.unit, stage);
        const body = JSON.stringify(packets, null, 2);
        if (!o.out) return out(body), 0;
        writeFileSync(o.out, body);
        print({ file: resolve(o.out), tasks: packets.map((p) => p.taskId) }, `${packets.length} task(s) written to ${resolve(o.out)}`);
        return 0;
      }
      case "submit": {
        const [course, taskId, file] = need(3);
        const source = file === "-" ? await (deps.stdin ?? (() => readAll(process.stdin)))() : readFileSync(file, "utf8");
        let result: unknown;
        try {
          result = JSON.parse(source.replace(/^\uFEFF/, ""));
        } catch (e) {
          throw new SkrollError("bad_json", `Result is not valid JSON: ${(e as Error).message}`, "Fix the file and submit again.");
        }
        const r = (await open()).submit(course, taskId, result);
        const human =
          r.status === "accepted"
            ? `Accepted. ${r.next} task(s) ready.`
            : r.status === "sent_back"
              ? `Verdicts recorded. The lesson goes back for repair. ${r.next} task(s) ready.`
            : [r.status === "rejected" ? `Rejected (${r.attemptsLeft} attempt(s) left):` : "Needs review:", ...r.errors.map((e) => `  ${e}`)].join("\n");
        print(r, human);
        return r.status === "accepted" || r.status === "sent_back" ? 0 : 1;
      }
      case "reopen": {
        const [course, taskId, feedback] = need(3);
        (await open()).reopen(course, taskId, feedback);
        print({ reopened: taskId }, `Reopened ${taskId}.`);
        return 0;
      }
      case "build": {
        const [course] = need(1);
        const r = await (await open()).build(course, { voice: !o["no-voice"] });
        print(r, [
          `Built version ${r.version}: ${r.reels} reels, ${r.minutes} min`,
          r.dir,
          `Objectives: ${r.coverage.taught}/${r.coverage.objectives} taught, ${r.coverage.practiced} practiced, ${r.coverage.missing.length} missing`,
          ...r.warnings.map((w) => `warning: ${w}`),
        ].join("\n"));
        return 0;
      }
      case "export": {
        const [course] = need(1);
        const file = await (await open()).exportHtml(course, o.out && resolve(o.out));
        print({ file }, `Exported ${file}`);
        return 0;
      }
      case "video": {
        const [course, id] = need(2);
        const eng = await open();
        const reels = eng.bundle(course).reels, reel = reels.find((r) => r.id === id);
        if (!reel) throw new SkrollError("unknown_lesson", `There is no lesson "${id}" in the latest build.`, `Lessons: ${reels.map((r) => r.id).join(", ")}`);
        const root = eng.buildDir(course), file = resolve(o.out ?? `${id}.mp4`);
        const server = await serve({ root });
        let tenth = 0;
        try {
          await renderVideo({
            url: `http://127.0.0.1:${(server.address() as { port: number }).port}/`, reelId: id, ms: reel.timeline.totalMs, audio: reel.audio && join(root, reel.audio), out: file,
            onProgress: (share) => { if (share * 10 >= tenth + 1) err(`Video ${(tenth = Math.floor(share * 10)) * 10}%`); },
          });
        } finally { server.close(); }
        print({ file }, `Saved ${file}`);
        return 0;
      }
      case "open": {
        const [course] = need(1);
        const port = int(o.port, "port");
        const root = (await open()).buildDir(course);
        const token = o.lan ? randomBytes(16).toString("hex") : undefined;
        const server = await serve({ root, port, token, host: o.lan ? "0.0.0.0" : "127.0.0.1" });
        const { port: bound } = server.address() as { port: number };
        const urls = token
          ? lanAddresses().map((ip) => `http://${ip}:${bound}/${token}/`)
          : [`http://127.0.0.1:${bound}/`];
        if (!urls.length) urls.push(`http://127.0.0.1:${bound}/${token}/`);
        if (token) err("Warning: anyone on this network who has the link can view this course.");
        print({ urls, root }, `${token ? "Open on your phone" : "Open"}: ${urls.join("\n  or ")}\nCtrl+C to stop.`);
        deps.onServe?.(server); // the listening server keeps the process alive
        return 0;
      }
      default:
        throw usage(`Unknown command "${command}".`);
    }
  } catch (e) {
    // parseArgs errors are usage errors too.
    const d = describeError((e as { code?: string }).code?.startsWith("ERR_PARSE_ARGS") ? usage((e as Error).message) : e);
    err(json ? JSON.stringify({ error: d }) : [`Error: ${d.message}`, d.hint].filter(Boolean).join("\n"));
    return 1;
  } finally {
    engine?.close();
  }
}
