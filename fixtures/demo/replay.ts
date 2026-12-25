/** Helpers for replaying the hand-written host submissions in answers/. */

/** Returns a copy of `answer` with every "@..." chunkId replaced by the chunk that holds its quote. */
export function resolveEvidence<T>(answer: T, hits: (quote: string) => string): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v === null || typeof v !== "object") return v;
    const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    if (typeof o.chunkId === "string" && o.chunkId.startsWith("@") && typeof o.quote === "string") o.chunkId = hits(o.quote);
    return o;
  };
  return walk(answer) as T;
}
