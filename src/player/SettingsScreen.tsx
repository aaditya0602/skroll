import { useState } from "react";
import { openReports, useApp } from "./app-state.ts";
import { exportText, importText } from "./storage.ts";
import { Send } from "./ui/Send.tsx";

export function SettingsScreen() {
  const app = useApp();
  const { settings, set, bundle, events } = app;
  const [out, setOut] = useState<string | null>(null), [copied, setCopied] = useState("");
  const [paste, setPaste] = useState(""), [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [sure, setSure] = useState(false);

  const reports = openReports(bundle, events).map((e) => ({ e, id: e.questionId ?? e.reelId!, title: e.questionId ? bundle.questions.find((q) => q.id === e.questionId)?.prompt : bundle.reels.find((r) => r.id === e.reelId)?.title })).filter((r) => r.title);

  const bring = async (text: string) => {
    try {
      const got = importText(bundle.courseId, text), before = new Set(events.map((e) => e.eventId));
      const fresh = got.filter((e) => !before.has(e.eventId)).length;
      await app.importEvents(got);
      setPaste("");
      setNote({ text: fresh ? `Added ${fresh} ${fresh === 1 ? "entry" : "entries"}.` : "You already have everything in that export." });
    } catch (e) { setNote({ text: (e as Error).message, bad: true }); }
  };
  const copy = (text: string) => {
    const fallback = () => setCopied("Copying is blocked here. Select the text and copy it yourself.");
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => setCopied("Copied."), fallback); else fallback();
  };

  return (
    <div className="page settings">
      <h1>Settings</h1>
      <section>
        <h2>Playback</h2>
        <fieldset className="radios across"><legend>Caption size</legend>
          {([[1, "Normal"], [1.18, "Large"], [1.36, "Largest"]] as const).map(([v, label]) => <label key={v} style={{ fontSize: `${16 * v}px` }}><input type="radio" name="caps" checked={settings.captionScale === v} onChange={() => set({ captionScale: v })} />{label}</label>)}
        </fieldset>
        <label className="switch"><span>Sound<small>Captions stay on either way.</small></span><input type="checkbox" role="switch" checked={!settings.muted} onChange={(e) => set({ muted: !e.target.checked })} /></label>
        <label className="switch"><span>Reduce motion<small>Jump between steps instead of animating.</small></span><input type="checkbox" role="switch" checked={app.reduced} onChange={(e) => set({ reduced: e.target.checked })} /></label>
      </section>

      <section>
        <h2>Your progress</h2>
        <p>{app.storage.label}. {events.length} {events.length === 1 ? "entry" : "entries"} so far.</p>
        <h3>Export</h3>
        <p className="hint">Copy this text to move your progress to another device, or to keep a backup.</p>
        {out === null ? <button className="btn quiet" onClick={() => { setOut(exportText(bundle.courseId, events)); setCopied(""); }}>Show export</button>
          : <><label className="field">Export<textarea readOnly rows={4} className="mono" value={out} onFocus={(e) => e.target.select()} /></label><div className="row"><button className="btn quiet" onClick={() => copy(out)}>Copy text</button><button className="btn quiet" onClick={() => setOut(null)}>Hide</button></div><p role="status" className="hint">{copied}</p></>}
        <h3>Import</h3>
        <label className="field">Paste an export<textarea rows={3} className="mono" value={paste} onChange={(e) => setPaste(e.target.value)} /></label>
        <div className="row wrap">
          <button className="btn quiet" disabled={!paste.trim()} onClick={() => void bring(paste)}>Add to my progress</button>
          <label className="btn quiet file">Choose a file<input type="file" accept=".json,.txt,application/json,text/plain" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void f.text().then(bring); }} /></label>
        </div>
        {note && <p role="status" className={note.bad ? "warn" : "hint"}>{note.text}</p>}
      </section>

      {reports.length > 0 && (
        <section>
          <h2>Problems you reported</h2>
          <ul className="missing">{reports.map(({ e, title }) => <li key={e.eventId}>{title}<span className="hint"> {e.note}</span></li>)}</ul>
          <p className="hint">Hand these to the assistant that builds your course. It rewrites those lessons and leaves the rest alone.</p>
          <Send label="Copy for your assistant" text={`Fix these problems I reported in the Skroll course "${bundle.courseId}":\n${reports.map((r) => `- ${r.id} ("${r.title}"): ${r.e.note}`).join("\n")}`} />
        </section>
      )}

      <section>
        <h2>Erase progress</h2>
        {!sure ? <button className="btn quiet danger" disabled={!events.length} onClick={() => setSure(true)}>Erase progress</button> : (
          <div className="confirm" role="group" aria-label="Confirm erasing">
            <p>This removes your answers, saved lessons and history for {bundle.title}, everywhere they are stored. It cannot be undone.</p>
            <div className="row"><button className="btn danger" onClick={() => void app.erase().then(() => { setSure(false); setNote(null); setOut(null); })}>Erase everything</button><button className="btn quiet" autoFocus onClick={() => setSure(false)}>Keep it</button></div>
          </div>
        )}
      </section>
    </div>
  );
}
