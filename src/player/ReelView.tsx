import { useEffect, useMemo, useRef, useState } from "react";
import type { FeedItem } from "../learning/api.ts";
import type { Reel } from "../schema/index.ts";
import { noteOn, sourceLine, useApp } from "./app-state.ts";
import { Icon, type IconName } from "./icons.tsx";
import { type Look, lookVars } from "./look.ts";
import { beatsOf, clockText, locate, sceneSpans } from "./playback.ts";
import { ReelStage } from "./ReelStage.tsx";
import { SimPanel } from "./sims/index.tsx";
import { Send } from "./ui/Send.tsx";
import { Sheet } from "./ui/Sheet.tsx";
import { useClock } from "./useClock.ts";

const WHY: Record<Extract<FeedItem, { kind: "reel" }>["why"], string> = { new: "New", review: "Review", repair: "Another way in", prerequisite: "Needed first" };
type Drawer = "explain" | "source" | "report" | "sim" | "saved";

interface Props { reel: Reel; why: Extract<FeedItem, { kind: "reel" }>["why"]; look: Look; active: boolean; autoplay: boolean; w: number; h: number; nextLabel: string; onNext(): void; onBack(): void }

export function ReelView({ reel, why, look, active, autoplay, w, h, nextLabel, onNext, onBack }: Props) {
  const app = useApp();
  const [src, setSrc] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const opened = useRef(false), finished = useRef(false);
  const about = { reelId: reel.id, conceptId: reel.conceptId };

  useEffect(() => {
    let on = true;
    if (active) void app.source.audio(reel).then((u) => on && setSrc(u));
    return () => { on = false; };
  }, [active, reel]);

  const clock = useClock(reel.timeline.totalMs, active, src, app.settings.muted, app.settings.fast ? 2 : 1, () => {
    if (!finished.current) app.record("reel-finish", about);
    finished.current = true;
  });

  // Seen means it actually played, not that it was on screen.
  useEffect(() => {
    if (clock.playing && !opened.current) { opened.current = true; app.record("reel-open", about); }
  }, [clock.playing]);
  useEffect(() => {
    if (!active) return;
    // Give the audio a moment to arrive so sound and picture start together.
    const t = autoplay ? setTimeout(clock.play, reel.audio ? 260 : 120) : undefined;
    return () => {
      clearTimeout(t);
      if (opened.current && !finished.current) { finished.current = true; app.record("reel-skip", about); }
    };
  }, [active]);
  useEffect(() => { if (drawer) clock.pause(); }, [drawer]);

  const saved = app.saved.includes(reel.id);
  const unmet = app.bundle.concepts.find((c) => c.id === reel.conceptId)?.prerequisites.filter((id) => app.progress.get(id)?.state === "new") ?? [];
  const toggle = () => (clock.playing ? clock.pause() : clock.play());
  const beats = useMemo(() => beatsOf(reel.timeline), [reel]);
  const step = (dir: 1 | -1) => {
    const i = beats.findLastIndex((b) => b.start <= clock.t + 1);
    const back = dir < 0 && clock.t - beats[i]!.start > 900 ? i : i + dir;
    clock.seek(beats[Math.max(0, Math.min(beats.length - 1, back))]!.start);
  };
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(el.tagName) || document.querySelector("dialog[open]")) return;
      if ((e.key === " " && !el.closest("button, a, [role=slider]")) || e.key === "k") { e.preventDefault(); toggle(); }
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const idle = !clock.playing && !clock.ended && clock.t === 0 && !autoplay;
  const action = (icon: IconName, label: string, onClick: () => void, extra: { pressed?: boolean; fill?: boolean } = {}) => (
    <button className="act" onClick={onClick} aria-pressed={extra.pressed}><Icon name={icon} size={23} fill={extra.fill} /><span>{label}</span></button>
  );

  return (
    <section className={`reel look-${look.id}`} style={lookVars(look)} aria-label={`Lesson: ${reel.title}`}>
      <ReelStage reel={reel} t={idle ? Math.min(1800, beats[0]!.end - 1) : clock.t} look={look} w={w} h={h} captionScale={app.settings.captionScale} reduced={app.reduced} />
      <button className="tap" onClick={toggle} aria-label={clock.playing ? "Pause" : clock.ended ? "Replay" : "Play"} />
      {!clock.playing && !clock.ended && active && (idle || clock.t > 0) && <div className="big-play" aria-hidden="true"><Icon name="play" size={40} fill /></div>}

      <header className="reel-top">
        <button className="icon-btn" onClick={onBack} aria-label="Back to home"><Icon name="back" /></button>
        <div className="reel-name"><b>{reel.title}</b><span>{WHY[why]}{unmet.length > 0 && why !== "prerequisite" ? `. Builds on ${app.bundle.concepts.find((c) => c.id === unmet[0])!.title}` : ""}</span></div>
        <button className="icon-btn" onClick={() => app.set({ muted: !app.settings.muted })} aria-label={app.settings.muted ? "Turn sound on" : "Turn sound off"} disabled={!reel.audio} title={reel.audio ? undefined : "This lesson has captions only"}>
          <Icon name={app.settings.muted || !reel.audio ? "muted" : "sound"} />
        </button>
        <button className="icon-btn speed" onClick={() => app.set({ fast: !app.settings.fast })} aria-pressed={app.settings.fast} aria-label="Double speed"><span aria-hidden="true">2×</span></button>
      </header>

      {clock.ended && (
        <div className="reel-end">
          <button onClick={clock.play}><Icon name="replay" size={20} />Replay</button>
          <button className="strong" onClick={onNext}>{nextLabel}<Icon name="down" size={20} /></button>
        </div>
      )}

      <footer className="reel-foot">
        <Scrubber reel={reel} t={clock.t} onSeek={clock.seek} onStep={step} />
        <div className="acts">
          {action("save", saved ? "Saved" : "Save", () => (saved ? setDrawer("saved") : app.record("bookmark", about)), { pressed: saved, fill: saved })}
          {action("source", "Source", () => setDrawer("source"))}
          {action("explain", "Explain more", () => setDrawer("explain"))}
          {reel.sim && action("sim", "Try it", () => { setDrawer("sim"); app.record("sim-used", about); })}
          {action("report", "Report", () => setDrawer("report"))}
        </div>
      </footer>

      {drawer === "explain" && (
        <Sheet title="Explain more" theme={look.id} style={lookVars(look)} onClose={() => setDrawer(null)}>
          {reel.deeper.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          <h3>Where this comes from</h3>
          {reel.deeper.evidence.map((e, i) => <Quote key={i} text={e.quote} from={sourceLine(app.bundle, e)} />)}
          <Ask reel={reel} />
        </Sheet>
      )}
      {drawer === "saved" && (
        <Sheet title="Saved lesson" theme={look.id} style={lookVars(look)} onClose={() => setDrawer(null)}>
          <Saved note={noteOn(app.events, reel.id)} onSave={(note) => { app.record("note", { ...about, note }); setDrawer(null); }} onRemove={() => { app.record("unbookmark", about); setDrawer(null); }} />
        </Sheet>
      )}
      {drawer === "source" && <Sheet title="Source" theme={look.id} style={lookVars(look)} onClose={() => setDrawer(null)}><Sources reel={reel} /></Sheet>}
      {drawer === "report" && <Sheet title="Report a problem" theme={look.id} style={lookVars(look)} onClose={() => setDrawer(null)}><Report about={`scene ${locate(reel.timeline, clock.t).scene + 1}`} back="Back to the lesson" reasons={["Something is wrong", "It is confusing", "The picture is broken", "Something else"]} onSend={(note) => app.record("report", { ...about, note })} onClose={() => setDrawer(null)} /></Sheet>}
      {drawer === "sim" && reel.sim && <Sheet title="Try it" tall theme={look.id} style={lookVars(look)} onClose={() => setDrawer(null)}><SimPanel sim={reel.sim} /></Sheet>}
    </section>
  );
}

function Scrubber({ reel, t, onSeek, onStep }: { reel: Reel; t: number; onSeek(ms: number): void; onStep(dir: 1 | -1): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const total = reel.timeline.totalMs, spans = sceneSpans(reel.timeline);
  const at = (x: number) => { const r = ref.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * total; };
  return (
    <div ref={ref} className="scrub" role="slider" tabIndex={0} aria-label="Position in lesson" aria-valuemin={0} aria-valuemax={Math.round(total / 1000)} aria-valuenow={Math.round(t / 1000)}
      aria-valuetext={`Scene ${locate(reel.timeline, t).scene + 1} of ${spans.length}, ${clockText(t)} of ${clockText(total)}`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onSeek(at(e.clientX)); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onSeek(at(e.clientX)); }}
      onKeyDown={(e) => {
        if (e.key === "Home" || e.key === "End") { e.preventDefault(); onSeek(e.key === "Home" ? 0 : total); }
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); onStep(e.key === "ArrowRight" ? 1 : -1); }
      }}>
      {spans.map((s, i) => <i key={i} style={{ flexGrow: s.end - s.start }}><b style={{ transform: `scaleX(${Math.max(0, Math.min(1, (t - s.start) / (s.end - s.start)))})` }} /></i>)}
    </div>
  );
}

export const Quote = ({ text, from }: { text: string; from: string }) => <figure className="quote"><blockquote>{text}</blockquote><figcaption>{from}</figcaption></figure>;

function Sources({ reel }: { reel: Reel }) {
  const { bundle } = useApp();
  const cited = reel.claims.filter((c) => c.origin === "source"), own = reel.claims.filter((c) => c.origin === "generated");
  return (
    <>
      {cited.length > 0 && <h3>From your course material</h3>}
      {cited.map((c, i) => <div className="claim" key={i}><p>{c.text}</p>{c.evidence.map((e, j) => <Quote key={j} text={e.quote} from={sourceLine(bundle, e)} />)}</div>)}
      {own.length > 0 && <><h3>Added by the lesson's author</h3><p className="hint">These examples are not in your material.</p><ul>{own.map((c, i) => <li key={i}>{c.text}</li>)}</ul></>}
    </>
  );
}

/** A question for the chat, with the lesson and its sources attached, so the answer starts from the course. */
function Ask({ reel }: { reel: Reel }) {
  const { bundle } = useApp();
  const [text, setText] = useState("");
  const quotes = [...new Set([...reel.claims.flatMap((c) => c.evidence), ...reel.deeper.evidence].map((e) => `> ${e.quote} (${sourceLine(bundle, e)})`))];
  const message = [
    `I am studying "${bundle.title}" and have a question about the lesson "${reel.title}".`,
    `My question: ${text.trim()}`,
    `The lesson says:\n${reel.claims.map((c) => `- ${c.text}`).join("\n")}`,
    ...(quotes.length ? [`It is based on these lines from my course files:\n${quotes.join("\n")}`] : []),
    `Answer from this material first, and tell me when you add something it does not say. If Skroll is connected, you can search the course "${bundle.courseId}" for more.`,
  ].join("\n\n");
  return (
    <>
      <h3>Still stuck?</h3>
      <label className="field">Ask your assistant<textarea rows={2} maxLength={600} placeholder="What I do not get is..." value={text} onChange={(e) => setText(e.target.value)} /></label>
      <Send label="Copy question with sources" text={message} disabled={!text.trim()} />
    </>
  );
}

function Saved({ note, onSave, onRemove }: { note: string; onSave(note: string): void; onRemove(): void }) {
  const [text, setText] = useState(note);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(text.trim()); }}>
      <label className="field">Your note<textarea rows={3} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button className="btn" disabled={text.trim() === note}>Save note</button>
      <button type="button" className="btn quiet" onClick={onRemove}>Remove from saved</button>
    </form>
  );
}

export function Report({ about, reasons, back, onSend, onClose }: { about: string; reasons: string[]; back: string; onSend(note: string): void; onClose(): void }) {
  const [reason, setReason] = useState(reasons[0]!), [text, setText] = useState(""), [sent, setSent] = useState(false);
  if (sent) return <><p role="status">Noted. The report is kept with your progress. Settings has a list to hand to your assistant.</p><button className="btn" onClick={onClose}>{back}</button></>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSend(`About ${about}. ${reason}. ${text.trim()}`.trim().slice(0, 300)); setSent(true); }}>
      <fieldset className="radios"><legend>What is the problem with {about}?</legend>
        {reasons.map((r) => <label key={r}><input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} />{r}</label>)}
      </fieldset>
      <label className="field">Details, if you like<textarea rows={3} maxLength={220} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button className="btn">Save report</button>
    </form>
  );
}
