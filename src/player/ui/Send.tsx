import { useState } from "react";
import { useApp } from "../app-state.ts";

/** Hands text to the chat the course is open in, or copies it when there is none. */
export function Send({ text, label, disabled }: { text: string; label: string; disabled?: boolean }) {
  const { source } = useApp();
  const [said, setSaid] = useState(""), [show, setShow] = useState(false);
  const go = async () => {
    try {
      if (source.ask) await source.ask(text); else await navigator.clipboard.writeText(text);
      setShow(false);
      setSaid(source.ask ? "Sent to the chat." : "Copied. Paste it into your chat.");
    } catch { setShow(true); setSaid("Copying is blocked here. Select the text and copy it yourself."); }
  };
  return (
    <>
      <button type="button" className="btn quiet" disabled={disabled} onClick={() => void go()}>{source.ask ? "Send to the chat" : label}</button>
      <p role="status" className="hint">{said}</p>
      {show && <label className="field">Text to copy<textarea readOnly rows={5} value={text} onFocus={(e) => e.target.select()} /></label>}
    </>
  );
}
