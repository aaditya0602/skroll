import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { learning } from "../learning/index.ts";
import type { FeedItem, SessionMode } from "../learning/api.ts";
import type { StudyEvent } from "../schema/index.ts";
import { AppContext, type AppState, type Note, type Screen, type Session, type Settings, savedReels } from "./app-state.ts";
import { CourseMap } from "./CourseMap.tsx";
import { Feed } from "./Feed.tsx";
import { loadFonts } from "./fonts.ts";
import { Home } from "./Home.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { SettingsScreen } from "./SettingsScreen.tsx";
import { type Source, type SourceError, openSource } from "./source.ts";
import { unlock } from "./sound.ts";
import { type Storage, deviceId, newId, openStorage } from "./storage.ts";
import { useMedia } from "./ui/hooks.ts";

const SETTINGS = "skroll:settings";
const readSettings = (): Settings => {
  const base: Settings = { captionScale: 1, muted: false, fast: false, reduced: null };
  try { return { ...base, ...JSON.parse(localStorage.getItem(SETTINGS) ?? "{}") }; } catch { return base; }
};

interface Ready { source: Source; storage: Storage; events: StudyEvent[]; hot: Partial<Hot> | null }

export function App() {
  const [ready, setReady] = useState<Ready | null>(null), [error, setError] = useState<SourceError | Error | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        const [source] = await Promise.all([openSource(), loadFonts()]);
        const storage = openStorage(source.bundle.courseId);
        const [events, hot] = await Promise.all([storage.load(), hotState()]);
        setReady({ source, storage, events, hot });
      } catch (e) { console.warn(e); setError(e as Error); }
    })();
  }, []);
  if (error) return <div className="status" role="alert"><h1>{"hint" in error ? error.message : "Skroll could not start."}</h1><p>{"hint" in error ? error.hint : "Reload the page. If that does not help, build the course again."}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div>;
  if (!ready) return <div className="status" role="status"><div className="loader" aria-hidden="true"><i /><i /><i /></div><p>Opening your course</p></div>;
  return <Main {...ready} />;
}

interface Hot { screen: Screen; session: Session | null }
/** Where the learner was before the host reloaded the page, if it kept that. */
const hotState = () => new Promise<Partial<Hot> | null>((done) => {
  const hot = window.claude?.hot;
  if (!hot?.ready) return done((hot?.data ?? null) as Partial<Hot> | null);
  setTimeout(() => done(null), 1500);
  hot.ready((data) => done((data ?? null) as Partial<Hot> | null));
});
const restore = (bundle: Source["bundle"], hot: Partial<Hot> | null): Hot | null => {
  const items = hot?.session?.items;
  if (!hot?.screen) return null;
  // A republished course may have dropped a lesson, so only restore what still exists.
  const known = Array.isArray(items) && items.every((i) => (i.kind === "reel" ? bundle.reels.some((r) => r.id === i.reelId) : i.kind === "question" ? bundle.questions.some((q) => q.id === i.questionId) : true));
  return known ? (hot as Hot) : { screen: hot.screen === "feed" ? "home" : hot.screen, session: null };
};

function Main({ source, storage, events: loaded, hot: kept }: Ready) {
  const { bundle } = source;
  const hot = useMemo(() => restore(bundle, kept), [bundle, kept]);
  const [events, setEvents] = useState(loaded);
  const [screen, setScreen] = useState<Screen>(hot?.screen ?? "home");
  const [session, setSession] = useState<Session | null>(hot?.session ?? null);
  const [run, setRun] = useState(0); // a new session gets a new feed
  const [autoplay, setAutoplay] = useState(false);
  const [settings, setSettings] = useState(readSettings);
  const [, relabel] = useState(0);
  const calm = useMedia("(prefers-reduced-motion: reduce)"), wide = useMedia("(min-width: 900px)");
  const live = useRef<Hot>({ screen, session });
  live.current = { screen, session };

  useEffect(() => {
    storage.onChange = () => relabel((n) => n + 1);
    window.claude?.hot?.snapshot(() => live.current);
  }, []);

  const progress = useMemo(() => learning.progress(bundle, events, new Date()), [bundle, events]);
  const saved = useMemo(() => savedReels(events), [events]);

  const record = useCallback((kind: StudyEvent["kind"], note: Note) => {
    const e: StudyEvent = { eventId: newId(), courseId: bundle.courseId, bundleVersion: bundle.version, at: new Date().toISOString(), deviceId: deviceId(), kind, ...note };
    setEvents((all) => [...all, e]);
    void storage.append(e).then(() => relabel((n) => n + 1));
    return e;
  }, [bundle, storage]);

  // Every way into the feed is a tap, so this is where sound gets its permission.
  const enter = (items: FeedItem[], mode: SessionMode | null) => {
    unlock();
    source.expand?.();
    setSession({ items, index: 0, mode, answers: {} });
    setAutoplay(true);
    setRun((n) => n + 1);
    setScreen("feed");
  };
  const go = (to: Screen) => { setScreen(to); if (to !== "feed") setSession(null); };

  const app: AppState = {
    source, bundle, events, progress, saved, storage, settings, reduced: settings.reduced ?? calm, record, go,
    set: (s) => setSettings((old) => { const next = { ...old, ...s }; try { localStorage.setItem(SETTINGS, JSON.stringify(next)); } catch { /* kept for this visit */ } return next; }),
    start: (mode) => enter(learning.planSession(bundle, events, mode, new Date()), mode),
    openReel(reelId) {
      const reel = bundle.reels.find((r) => r.id === reelId)!;
      const questions = reel.questionIds.filter((id) => bundle.questions.some((q) => q.id === id)).map((questionId): FeedItem => ({ kind: "question", questionId, why: "practice" }));
      const ms = reel.timeline.totalMs + questions.length * 35_000;
      enter([{ kind: "reel", reelId, why: progress.get(reel.conceptId)?.state === "new" ? "new" : "review" }, ...questions, { kind: "stop", minutes: Math.ceil(ms / 60_000), reels: 1, questions: questions.length }], null);
    },
    async importEvents(more) {
      for (const e of more) await storage.append(e);
      setEvents((all) => learning.mergeEvents(all, more));
    },
    async erase() { await storage.erase(); setEvents([]); relabel((n) => n + 1); },
  };

  const tabs = ([["home", "Home"], ["map", "Map"], ["settings", "Settings"]] as [Screen & IconName, string][]).filter(([id]) => !(wide && id === "map"));
  const shown = wide && screen === "map" ? "home" : screen;
  return (
    <AppContext value={app}>
      <div className="app">
        {wide && <aside className="side" aria-label="Course map"><CourseMap /></aside>}
        <main className="phone">
          {shown === "feed" && session ? <Feed key={run} session={session} autoplay={autoplay} update={(fn) => setSession((s) => s && fn(s))} /> : (
            <>
              <div className="screen" key={shown}>{shown === "map" ? <CourseMap /> : shown === "settings" ? <SettingsScreen /> : <Home />}</div>
              <nav className="tabs" aria-label="Main">{tabs.map(([id, label]) => <button key={id} aria-current={shown === id ? "page" : undefined} onClick={() => go(id)}><Icon name={id} />{label}</button>)}</nav>
            </>
          )}
        </main>
      </div>
    </AppContext>
  );
}
