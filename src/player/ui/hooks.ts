import { type RefObject, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

export function useSize<T extends HTMLElement>(): [RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [size, set] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const read = () => set((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, size];
}

export function useMedia(query: string) {
  return useSyncExternalStore((fn) => { const m = matchMedia(query); m.addEventListener("change", fn); return () => m.removeEventListener("change", fn); }, () => matchMedia(query).matches);
}
