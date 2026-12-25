/** Prerequisite graph: cycle detection and a stable teaching order. */
import type { Concept, Unit } from "../schema/index.ts";

type Node = Pick<Concept, "id" | "unitId" | "prerequisites">;

/** A cycle as a path that starts and ends on the same id, or null. Unknown prerequisites are ignored. */
export function findCycle(concepts: Node[]): string[] | null {
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const done = new Set<string>();
  const visit = (id: string, path: string[]): string[] | null => {
    if (path.includes(id)) return [...path.slice(path.indexOf(id)), id];
    if (done.has(id)) return null;
    for (const p of byId.get(id)?.prerequisites ?? []) {
      const cycle = byId.has(p) && visit(p, [...path, id]);
      if (cycle) return cycle;
    }
    done.add(id);
    return null;
  };
  for (const c of concepts) {
    const cycle = visit(c.id, []);
    if (cycle) return cycle;
  }
  return null;
}

/** Prerequisites first, then unit order, then the order the planner listed them in. Expects no cycle. */
export function topoSort<T extends Node>(concepts: T[], units: Unit[]): T[] {
  const unitOrder = new Map(units.map((u) => [u.id, u.order]));
  const rest = concepts
    .map((concept, i) => ({ concept, i, unit: unitOrder.get(concept.unitId) ?? Infinity }))
    .sort((a, b) => (a.unit === b.unit ? a.i - b.i : a.unit - b.unit))
    .map((x) => x.concept);
  const out: T[] = [];
  while (rest.length) {
    const waiting = new Set(rest.map((c) => c.id));
    const next = rest.findIndex((c) => !c.prerequisites.some((p) => waiting.has(p)));
    out.push(...rest.splice(Math.max(next, 0), 1));
  }
  return out;
}
