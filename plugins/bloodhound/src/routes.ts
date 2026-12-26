import { compare } from "./text.ts";

// The shortest ways through a graph, found from the end: one walk back from
// the goals gives the way from everywhere, however many accounts there are.

export interface Hop {
  from: string;
  to: string;
  kind: string;
}

export interface Walk {
  /** For every object that was reached: what comes next, and how many steps are left. */
  next: Map<string, { hop: Hop | null; left: number }>;
  /** Every way out of a start that leads on, the shortest first. */
  exits: Hop[];
}

/**
 * `into` gives what leads to an object, the clearest first when there are
 * several from the same one. `name` decides between ways that are as long, so
 * the same data gives the same paths whatever order it came in.
 */
export function walkBack(goals: string[], o: { into: (id: string) => Hop[]; isStart: (id: string) => boolean; name: (id: string) => string; maxSteps: number }): Walk {
  const next: Walk["next"] = new Map(goals.map((g) => [g, { hop: null, left: 0 }]));
  const exits: Hop[] = [];
  let layer = goals;
  for (let steps = 1; layer.length && steps <= o.maxSteps; steps++) {
    const named = layer.map((id) => ({ id, name: o.name(id) })).sort((a, b) => compare(a.name, b.name) || compare(a.id, b.id));
    layer = [];
    for (const { id } of named) {
      const seen = new Set<string>();
      for (const hop of o.into(id)) {
        if (seen.has(hop.from)) continue;
        seen.add(hop.from);
        // A start is where a path begins, so nothing needs to lead to it.
        if (o.isStart(hop.from)) {
          if (next.get(hop.from)?.left !== 0) exits.push(hop);
          continue;
        }
        if (next.has(hop.from)) continue;
        next.set(hop.from, { hop, left: steps });
        layer.push(hop.from);
      }
    }
  }
  return { next, exits };
}

/** The whole way, from the first hop on. */
export function follow({ next }: Walk, first: Hop): Hop[] {
  const hops = [first];
  for (let hop = next.get(first.to)?.hop; hop; hop = next.get(hop.to)?.hop) hops.push(hop);
  return hops;
}
