/** One shared <audio>. Browsers only allow sound after a tap, and an element that has been tapped stays allowed. */
export const audio: HTMLAudioElement | null = typeof Audio === "undefined" ? null : new Audio();
let unlocked = false;

// 0.05 s of silence.
function silence() {
  const n = 400, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + n, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true); v.setUint16(34, 8, true); text(36, "data"); v.setUint32(40, n, true);
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...b))}`;
}

/** Call from a click handler. Safe to call again. */
export function unlock() {
  if (unlocked || !audio) return;
  unlocked = true;
  audio.src = silence();
  audio.play().catch(() => { unlocked = false; });
}
