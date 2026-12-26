/** Finds the course: inline in the page, handed over by an MCP host, or a file next to the page. */
import type { App } from "@modelcontextprotocol/ext-apps";
import type { CourseBundle, Reel } from "../schema/index.ts";

export interface Source {
  bundle: CourseBundle;
  /** A URL the audio element can play, or null for a caption-only reel. */
  audio(reel: Reel): Promise<string | null>;
  /** Asks the host for more room, where there is a host. Call from a click. */
  expand?(): void;
  /** Puts a message from the learner into the chat the course is open in, where there is one. */
  ask?(text: string): Promise<void>;
}
export class SourceError extends Error {
  hint: string;
  constructor(message: string, hint: string) { super(message); this.hint = hint; }
}

const inlineJson = <T,>(id: string): T | null => {
  const text = document.getElementById(id)?.textContent?.trim();
  return text ? (JSON.parse(text) as T) : null;
};

function check(data: unknown): CourseBundle {
  const b = data as Partial<CourseBundle> | null;
  if (!b || !Array.isArray(b.reels) || !Array.isArray(b.concepts) || !b.courseId) throw new SourceError("This course file is not complete.", "Build the course again, then reload this page.");
  if (b.schemaVersion !== 1) throw new SourceError("This course was built by a different version of Skroll.", "Build the course again, then reload this page.");
  return b as CourseBundle;
}

export async function openSource(): Promise<Source> {
  const inline = inlineJson<unknown>("skroll-course");
  if (inline) {
    const sounds = inlineJson<Record<string, string>>("skroll-audio") ?? {};
    return { bundle: check(inline), audio: async (r) => sounds[r.id] ?? (r.audio ? sounds[r.audio] : undefined) ?? null };
  }
  const embedded = window.parent !== window && !window.claude?.use;
  if (!embedded) return fromFile();
  // A plain iframe looks the same as an MCP host until something answers.
  return fromHost().catch((e) => { if (e instanceof SourceError) throw e; return fromFile(); });
}

async function fromFile(): Promise<Source> {
  let res: Response;
  try { res = await fetch("course.json"); }
  catch { throw new SourceError("The course file could not be opened.", "If you opened this page from a folder, use the single-file export instead, or serve the folder with a local web server."); }
  if (!res.ok) throw new SourceError("There is no course here yet.", "Build a course with Skroll, then open the page from that build.");
  let data: unknown;
  try { data = await res.json(); } catch { throw new SourceError("There is no course here yet.", "Build a course with Skroll, then open the page from that build."); }
  return { bundle: check(data), audio: async (r) => r.audio ?? null };
}

const within = <T,>(p: Promise<T>, ms: number, error: () => Error) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(error()), ms))]);

async function fromHost(): Promise<Source> {
  const { App } = await import("@modelcontextprotocol/ext-apps");
  const app: App = new App({ name: "Skroll", version: "1" }, {}, { autoResize: false });
  const result = new Promise<{ structuredContent?: unknown; isError?: boolean }>((ok) => { app.addEventListener("toolresult", (r) => ok(r)); });
  await within(app.connect(), 4000, () => new Error("no host"));
  void app.sendSizeChanged({ height: 760 });
  const got = await within(result, 60_000, () => new SourceError("The course did not arrive.", "Close this view and ask to open the course again."));
  const payload = got.structuredContent as { bundle?: unknown } | undefined;
  if (got.isError || !payload?.bundle) throw new SourceError("The course could not be opened.", "Ask to open the course again. If it keeps failing, build the course again.");
  const bundle = check(payload.bundle);
  const cache = new Map<string, Promise<string | null>>();
  return {
    bundle,
    audio(reel) {
      if (!reel.audio) return Promise.resolve(null);
      let hit = cache.get(reel.id);
      if (!hit) {
        hit = app.callServerTool({ name: "skroll_get_audio", arguments: { courseId: bundle.courseId, reelId: reel.id } })
          .then((r) => { const uri = (r.structuredContent as { dataUri?: unknown } | undefined)?.dataUri; return typeof uri === "string" && uri.startsWith("data:audio/") ? uri : null; })
          .catch(() => { cache.delete(reel.id); return null; });
        cache.set(reel.id, hit);
      }
      return hit;
    },
    async ask(text) {
      const { isError } = await app.sendMessage({ role: "user", content: [{ type: "text", text }] });
      if (isError) throw new Error("The chat did not take the message.");
    },
    expand() {
      if (app.getHostContext()?.availableDisplayModes?.includes("fullscreen")) app.requestDisplayMode({ mode: "fullscreen" }).catch(() => {});
    },
  };
}
