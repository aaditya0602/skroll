import { useCallback, useEffect, useRef, useState } from "react";
import { audio } from "./sound.ts";

export interface Clock { t: number; playing: boolean; ended: boolean; hasAudio: boolean; play(): void; pause(): void; seek(ms: number): void }

/** The reel's single clock: the audio's own time when it plays, frame time otherwise. */
export function useClock(total: number, active: boolean, src: string | null, muted: boolean, rate: number, onEnd: () => void): Clock {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);
  const now = useRef(0), end = useRef(onEnd), speed = useRef(rate);
  end.current = onEnd;
  speed.current = rate; // read every frame, so changing it does not interrupt playback
  const live = active && !!src && !broken && !!audio;

  const seek = useCallback((ms: number) => {
    now.current = Math.min(total, Math.max(0, ms));
    if (live && audio!.src) audio!.currentTime = now.current / 1000;
    setT(now.current);
  }, [total, live]);

  // Load this reel's audio when it becomes the active one.
  useEffect(() => {
    if (!live) return;
    audio!.src = src!;
    audio!.currentTime = now.current / 1000;
    const fail = () => setBroken(true);
    audio!.addEventListener("error", fail);
    return () => { audio!.removeEventListener("error", fail); audio!.pause(); };
  }, [live, src]);

  useEffect(() => { if (audio) audio.muted = muted; }, [muted, live]);
  // Loading a new file resets playbackRate to the default one, so set both.
  useEffect(() => { if (audio) audio.defaultPlaybackRate = audio.playbackRate = rate; }, [rate, live, src]);
  useEffect(() => { if (!active) setPlaying(false); }, [active]);

  useEffect(() => {
    if (!playing || !active) return;
    let frame = 0, last = performance.now(), heard = -1, heardAt = last;
    if (live) audio!.play().catch((e: DOMException) => { if (e.name !== "AbortError") setBroken(true); });
    const tick = (at: number) => {
      const dt = Math.min(100, Math.max(0, at - last));
      last = at;
      if (live) {
        // currentTime moves in steps; run on between them so motion stays smooth.
        const audioNow = audio!.currentTime * 1000;
        if (audioNow !== heard) { heard = audioNow; heardAt = at; }
        const smooth = audio!.paused ? audioNow : audioNow + Math.min(120, at - heardAt) * speed.current;
        now.current = audio!.ended ? total : Math.abs(smooth - now.current) < 60 * speed.current ? Math.max(now.current, smooth) : smooth;
      } else now.current += dt * speed.current;
      if (now.current >= total - 1) {
        now.current = total;
        setT(total);
        setPlaying(false);
        end.current();
        return;
      }
      setT(now.current);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); if (live) audio!.pause(); };
  }, [playing, active, live, total]);

  useEffect(() => {
    const hide = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  const play = useCallback(() => { if (now.current >= total - 1) seek(0); setPlaying(true); }, [total, seek]);
  const pause = useCallback(() => setPlaying(false), []);
  return { t, playing, ended: t >= total - 1, hasAudio: !!src && !broken, play, pause, seek };
}
