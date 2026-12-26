/** Turns verified lessons into a versioned bundle the player can open, and into one shareable HTML file. */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { CourseBundle, SCHEMA_VERSION, THEMES, type CourseBundle as Bundle, type Question, type Reel, type ReelDraft, type Theme, type Timeline } from "../schema/index.ts";
import { SkrollError, type BuildResult } from "./api.ts";
import { citations } from "./evidence.ts";
import { sha } from "./ingest.ts";
import { getChunk, getMeta, setMeta, type Db } from "./store.ts";
import { loadPlan, verifiedLessons } from "./tasks.ts";
import { toMathml } from "./validate.ts";

export interface Voice {
  narrateReel(reel: ReelDraft, outFile: string): Promise<{ timeline: Timeline }>;
  estimateTimeline(reel: ReelDraft): Timeline;
}
export const PLAYER_HTML = fileURLToPath(new URL("../../dist/player/index.html", import.meta.url));

const PREFERRED: Record<ReelDraft["format"], Theme> = {
  explainer: "notebook", walkthrough: "notebook", recap: "notebook",
  comparison: "poster", misconception: "poster",
  "code-trace": "nightboard", timeline: "nightboard",
};

/** Never the theme of the reel before, never the theme in `avoid`; then the least used, with a head start for the format's own look. */
function themePicker() {
  const used = new Map<Theme, number>(THEMES.map((t) => [t, 0]));
  let previous: Theme | undefined;
  return (format: ReelDraft["format"], avoid?: Theme): Theme => {
    const cost = (t: Theme) => used.get(t)! - (PREFERRED[format] === t ? 1.5 : 0);
    const pick = THEMES.filter((t) => t !== previous && t !== avoid).reduce((a, b) => (cost(b) < cost(a) ? b : a));
    used.set(pick, used.get(pick)! + 1);
    previous = pick;
    return pick;
  };
}

export async function build(db: Db, dir: string, courseId: string, o: { voice: Voice | null; estimate: Voice["estimateTimeline"]; player: string; now: number }): Promise<BuildResult> {
  const plan = loadPlan(db);
  const lessons = verifiedLessons(db, plan.concepts);
  if (!lessons.length) throw new SkrollError("nothing_verified", "No lesson has passed its check yet, so there is nothing to build.", "Work through the ready tasks until at least one concept has an accepted verify task.");
  if (!existsSync(o.player)) throw new SkrollError("player_missing", "The player has not been built.", "Run `npm run build` in the Skroll folder, then build the course again.");

  const builds = join(dir, "builds");
  mkdirSync(builds, { recursive: true });
  const version = Math.max(Number(getMeta(db, "version") ?? 0), ...readdirSync(builds).map((n) => Number(n) || 0)) + 1;
  const temp = join(builds, `.tmp-${version}-${process.pid}`);
  const warnings: string[] = [];
  const outdated = lessons.filter((l) => l.outdated);
  if (outdated.length) warnings.push(`Still being rewritten, so this build has the previous version: ${outdated.map((l) => l.concept.title).join(", ")}.`);
  let before: Bundle | undefined;
  try { before = readBundle(buildDir(db, dir)); } catch { /* the first build, or its folder was deleted */ }
  /** Compared without chunk ids: a quote whose page moved is still the same lesson. */
  const same = (a: object, b: object) => Object.keys(b).every((k) => plain(a[k as never]) === plain(b[k as never]));
  const plain = (v: unknown) => JSON.stringify(v, (key, x) => (key === "chunkId" ? undefined : x));
  const since = (draft: ReelDraft) => {
    const old = before?.reels.find((r) => r.id === draft.id);
    return old && same(old, draft) ? (old.since ?? 1) : version;
  };
  const questionSince = (q: Question) => {
    const old = before?.questions.find((x) => x.id === q.id);
    return old && same(old, q) ? (before!.questionsSince?.[q.id] ?? 1) : version;
  };
  try {
    mkdirSync(join(temp, "audio"), { recursive: true });
    const pickTheme = themePicker();
    let voice = o.voice;
    let spokenFor = 0, failed = 0;

    const compile = async (draft: ReelDraft, questionIds: string[], avoid?: Theme): Promise<Reel> => {
      const theme = pickTheme(draft.format, avoid);
      const mathml = Object.fromEntries(draft.scenes.flatMap((s, i) => (s.kind === "equation" ? [[String(i), s.beats.map((b) => toMathml(b.latex))]] : [])));
      let spoken: { timeline: Timeline; audio: string } | undefined;
      if (voice) {
        // Recording takes minutes per lesson. stderr, because stdout carries results and the MCP protocol.
        console.error(`Voice ${++spokenFor}/${lessons.length * 2}: ${draft.title}`);
        try {
          const cached = await narrate(voice, draft, join(dir, "audio-cache"));
          spoken = { timeline: cached.timeline, audio: `audio/${draft.id}.mp3` };
          copyFileSync(cached.mp3, join(temp, spoken.audio));
        } catch (e) {
          spoken = undefined;
          warnings.push(`No voice for "${draft.title}", captions only: ${e instanceof Error ? e.message : String(e)}`);
          // Two failures and no success so far means the voice itself is broken, not one reel.
          if (++failed >= 2 && !readdirSync(join(temp, "audio")).length) {
            warnings.push("The voice does not work, so the remaining reels are captions only too.");
            voice = null;
          }
        }
      }
      return { ...draft, theme, questionIds, mathml, since: since(draft), ...(spoken ?? { timeline: o.estimate(draft) }) };
    };

    const core: Reel[] = [];
    for (const l of lessons) core.push(await compile(l.core, l.questions.map((q) => q.id)));
    const remedial: Reel[] = [];
    for (const [i, l] of lessons.entries()) remedial.push(await compile(l.remedial, l.questions.map((q) => q.id), core[i]!.theme));

    const reels = [...core, ...remedial];
    const questions = lessons.flatMap((l) => l.questions);
    const included = new Set(lessons.map((l) => l.concept.id));
    // A prerequisite that is not in this build yet would be a dead link for the learner.
    const concepts = lessons.map((l) => ({ ...l.concept, prerequisites: l.concept.prerequisites.filter((p) => included.has(p)) }));
    const taught = plan.objectives.filter((ob) => concepts.some((c) => c.objectiveIds.includes(ob.id)));
    const cited = new Set(citations([plan.objectives, plan.dates, concepts, reels, questions]).map((c) => c.chunkId));
    const checked = CourseBundle.safeParse({
      schemaVersion: SCHEMA_VERSION,
      courseId,
      version,
      title: getMeta(db, "title")!,
      builtAt: new Date(o.now).toISOString(),
      units: plan.units,
      objectives: plan.objectives,
      concepts,
      reels,
      questions,
      sources: [...cited].flatMap((id) => getChunk(db, id) ?? []).map(({ chunkId, docTitle, locator }) => ({ chunkId, docTitle, locator })),
      dates: plan.dates,
      questionsSince: Object.fromEntries(questions.map((q) => [q.id, questionSince(q)] as const).filter(([, v]) => v > 1)),
      coverage: {
        objectives: plan.objectives.length,
        supported: plan.objectives.filter((ob) => ob.status === "supported").length,
        taught: taught.length,
        // Every verified lesson comes with questions, so what is taught is also practiced.
        practiced: taught.length,
        missing: plan.objectives.filter((ob) => ob.status === "missing").map((ob) => ob.id),
      },
    });
    if (!checked.success) throw new SkrollError("invalid_bundle", `The finished course failed its final check: ${checked.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`, "The previous build is untouched. This is a bug in Skroll; please report it.");

    writeFileSync(join(temp, "course.json"), JSON.stringify(checked.data));
    copyFileSync(o.player, join(temp, "index.html"));
    const out = join(builds, String(version));
    await moveDir(temp, out);
    setMeta(db, "version", String(version));
    return { version, dir: out, reels: reels.length, minutes: Math.round(core.reduce((ms, r) => ms + r.timeline.totalMs, 0) / 6000) / 10, coverage: checked.data.coverage, warnings };
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Audio depends only on the voice, the words and how they fall into beats, so that is the cache key. */
async function narrate(voice: Voice, reel: ReelDraft, cache: string): Promise<{ mp3: string; timeline: Timeline }> {
  const key = sha(JSON.stringify([process.env.SKROLL_VOICE ?? "", reel.scenes.map((s) => s.beats.map((b) => b.say))])).slice(0, 32);
  const mp3 = join(cache, `${key}.mp3`);
  const timing = join(cache, `${key}.json`);
  if (!existsSync(timing) || !existsSync(mp3)) {
    mkdirSync(cache, { recursive: true });
    const { timeline } = await voice.narrateReel(reel, mp3);
    // Written last: its presence means the audio is complete.
    writeFileSync(timing, JSON.stringify(timeline));
  }
  return { mp3, timeline: JSON.parse(readFileSync(timing, "utf8")) };
}

/** Windows virus scanners briefly lock files that were just written, so a refused rename is worth a few tries. */
async function moveDir(from: string, to: string) {
  for (let tries = 5; ; tries--) {
    try {
      return renameSync(from, to);
    } catch (e) {
      if (!tries) throw e;
      await sleep(200);
    }
  }
}

export function buildDir(db: Db, dir: string): string {
  const path = join(dir, "builds", getMeta(db, "version") ?? "0");
  if (!existsSync(join(path, "course.json"))) throw new SkrollError("not_built", "This course has not been built yet.", "Build it first.");
  return path;
}

export const readBundle = (from: string): CourseBundle => CourseBundle.parse(JSON.parse(readFileSync(join(from, "course.json"), "utf8")));

/** Everything in one file. The data goes in front of the app's own script, so it exists when that script runs. */
export function exportHtml(from: string, courseId: string, outFile = join(from, "..", "..", "exports", `${courseId}.html`)): string {
  const html = readFileSync(join(from, "index.html"), "utf8");
  const bundle = readBundle(from);
  const audio = Object.fromEntries(bundle.reels.flatMap((r) => (r.audio ? [[r.audio, `data:audio/mpeg;base64,${readFileSync(join(from, r.audio)).toString("base64")}`]] : [])));
  const script = (id: string, data: unknown) => `<script type="application/json" id="${id}">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>\n`;
  const at = [html.search(/<script\b[^>]*\btype=["']?module/i), html.lastIndexOf("</body>")].find((i) => i >= 0) ?? html.length;
  const file = resolve(outFile);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, html.slice(0, at) + script("skroll-course", bundle) + script("skroll-audio", audio) + html.slice(at));
  renameSync(`${file}.tmp`, file);
  return file;
}
