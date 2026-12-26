import { learning } from "../learning/index.ts";
import type { StudyEvent } from "../schema/index.ts";

export interface Storage {
  load(): Promise<StudyEvent[]>;
  append(e: StudyEvent): Promise<void>;
  /** Where progress really is right now, in words for the learner. */
  readonly label: string;
  /** Called whenever the label changes. */
  onChange?: () => void;
  erase(): Promise<void>;
}

export const LABELS = {
  synced: "Synced privately to your Claude account",
  device: "Saved on this device only",
  blocked: "Not saved: storage is blocked",
} as const;

const DEVICE = "skroll:device";
const localKey = (courseId: string) => `skroll:${courseId}:events`;
const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
export { newId };

let device: string | undefined;
export function deviceId(): string {
  if (device) return device;
  try {
    device = localStorage.getItem(DEVICE) ?? undefined;
    if (!device) localStorage.setItem(DEVICE, (device = newId().slice(0, 12)));
  } catch { /* storage blocked: the id lasts for this visit */ }
  return (device ??= newId().slice(0, 12));
}

/** Local storage when allowed, otherwise memory. */
export class LocalStorage implements Storage {
  label: string = LABELS.device;
  private events: StudyEvent[] = [];
  private key: string;
  constructor(courseId: string) { this.key = localKey(courseId); }

  private read(): StudyEvent[] {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(this.key) ?? "[]");
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  }
  private write() {
    try { localStorage.setItem(this.key, JSON.stringify(this.events)); this.label = LABELS.device; }
    catch { this.label = LABELS.blocked; }
  }
  async load() {
    this.events = learning.mergeEvents(this.events, this.read());
    this.write();
    return this.events;
  }
  async append(e: StudyEvent) { this.add([e]); }
  /** Another tab may have written since, so always merge with what is there. */
  add(more: StudyEvent[]) {
    this.events = learning.mergeEvents(learning.mergeEvents(this.read(), this.events), more);
    this.write();
  }
  async erase() {
    this.events = [];
    try { localStorage.removeItem(this.key); } catch { /* nothing was stored */ }
  }
}

// ---------------------------------------------------------------- Claude artifact

interface Snap { exists: boolean; id?: string; data(): { course?: string; events?: StudyEvent[] } | undefined }
interface Doc { set(data: object): Promise<unknown>; delete(): Promise<unknown> }
interface Db { collection(path: string): { get(): Promise<{ docs: Snap[] }> }; doc(path: string): Doc }
interface ClaudeHost { use(name: string): Promise<unknown>; hot?: Hot }
export interface Hot { snapshot(fn: () => unknown): void; ready?(fn: (data: unknown) => void): void; data?: unknown }
declare global { interface Window { claude?: ClaudeHost } }

const timeout = <T,>(p: Promise<T>, ms: number) => new Promise<T>((ok, no) => { const t = setTimeout(() => no(new Error("timeout")), ms); p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); no(e); }); });
const dayOf = (e: StudyEvent) => e.at.slice(0, 10).replaceAll("-", "");

/** One private document per device per day, so devices never overwrite each other. */
export class ClaudeStorage implements Storage {
  label: string = LABELS.device;
  onChange?: () => void;
  private local: LocalStorage;
  private db?: Db;
  private base = "";
  /** This device's documents, by day. */
  private mine = new Map<string, StudyEvent[]>();
  private dirty = new Set<string>();
  private busy = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  private courseId: string;
  private host: ClaudeHost;
  private wait: number;
  constructor(courseId: string, host: ClaudeHost, wait = 10_000) { this.courseId = courseId; this.host = host; this.wait = wait; this.local = new LocalStorage(courseId); }

  private prefix() { return `${this.courseId}-${deviceId()}-`; }
  private say(label: string) { if (label !== this.label) { this.label = label; this.onChange?.(); } }

  async load() {
    const local = await this.local.load();
    this.say(this.local.label);
    try {
      const remote = await timeout(this.connect(), this.wait);
      const known = new Set(remote.map((e) => e.eventId));
      this.local.add(remote);
      // Anything saved while offline goes up now.
      for (const e of local) if (!known.has(e.eventId)) this.queue(e);
      return learning.mergeEvents(local, remote);
    } catch {
      this.db = undefined; // never write what we could not first read
      return local;
    }
  }

  private async connect() {
    const [db, user] = (await Promise.all([this.host.use("db"), this.host.use("user")])) as [Db | null, { id(): Promise<string> } | null];
    if (!db || !user) throw new Error("no database");
    this.base = `data/users/${await user.id()}`;
    const { docs } = await db.collection(this.base).get();
    const all: StudyEvent[] = [];
    for (const d of docs) {
      const data = d.exists === false ? undefined : d.data();
      if (data?.course !== this.courseId || !Array.isArray(data.events)) continue;
      const events = data.events.map((e) => ({ ...e })); // snapshots are frozen
      all.push(...events);
      if (d.id?.startsWith(this.prefix())) this.mine.set(d.id.slice(this.prefix().length), events);
    }
    this.db = db;
    return all;
  }

  async append(e: StudyEvent) {
    await this.local.append(e);
    if (this.label !== LABELS.synced) this.say(this.local.label);
    this.queue(e);
  }

  private queue(e: StudyEvent) {
    if (!this.db) return;
    const day = dayOf(e);
    this.mine.set(day, learning.mergeEvents(this.mine.get(day) ?? [], [e]));
    this.dirty.add(day);
    this.later(900);
  }
  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { for (const day of [...this.dirty]) void this.flush(day); }, ms);
  }
  /** At most one write in flight per document; changes made meanwhile go in the next one. */
  private async flush(day: string) {
    if (!this.db || this.busy.has(day)) return;
    this.busy.add(day);
    this.dirty.delete(day);
    try {
      await this.db.doc(`${this.base}/${this.prefix()}${day}`).set({ course: this.courseId, events: [...(this.mine.get(day) ?? [])] });
      this.say(LABELS.synced);
      if (this.dirty.has(day)) this.later(900);
    } catch {
      this.dirty.add(day);
      this.say(this.local.label);
      this.later(30_000);
    } finally { this.busy.delete(day); }
  }

  async erase() {
    clearTimeout(this.timer);
    this.dirty.clear();
    this.mine.clear();
    await this.local.erase();
    if (!this.db) return;
    const { docs } = await this.db.collection(this.base).get();
    await Promise.all(docs.filter((d) => d.id && d.data()?.course === this.courseId).map((d) => this.db!.doc(`${this.base}/${d.id}`).delete()));
  }
}

export const openStorage = (courseId: string): Storage =>
  typeof window !== "undefined" && window.claude?.use ? new ClaudeStorage(courseId, window.claude) : new LocalStorage(courseId);

// ---------------------------------------------------------------- export and import

export const exportText = (courseId: string, events: StudyEvent[]) => JSON.stringify({ skroll: 1, courseId, events });

const KINDS = ["reel-open", "reel-finish", "reel-skip", "answer", "bookmark", "unbookmark", "report", "sim-used", "note", "exam"];
/** Reads an export. Anything that does not look like one of our events is dropped. */
export function importText(courseId: string, text: string): StudyEvent[] {
  let data: { skroll?: number; courseId?: string; events?: unknown };
  try { data = JSON.parse(text); } catch { throw new Error("That is not a Skroll export. Paste the whole text, from the first bracket to the last."); }
  if (data?.skroll !== 1 || !Array.isArray(data.events)) throw new Error("That is not a Skroll export.");
  if (data.courseId !== courseId) throw new Error("That export is from a different course.");
  return (data.events as StudyEvent[]).filter((e) => e && typeof e.eventId === "string" && e.eventId.length >= 8 && KINDS.includes(e.kind) && !Number.isNaN(Date.parse(e.at)) && e.courseId === courseId);
}
