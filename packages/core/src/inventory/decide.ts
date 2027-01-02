import { canonical } from "./clean";
import type { Exposure } from "./words";

// What counts when several sources say something about the same field.

export interface Said {
  sourceId: string;
  value: unknown;
  /** A person said so and holds on to it. */
  held: boolean;
  observedAt: Date;
}

/**
 * What a person holds; else what the source says that this field belongs to; else what was seen last. At the same moment
 * the one with the lower id, so that the order they came in never matters. Empty is no value: nobody clears a field by
 * not knowing it, only by hand.
 */
export function winner<T extends Said>(said: readonly T[], leads: (sourceId: string) => boolean): T | null {
  const rank = (s: T) => (s.held ? 2 : leads(s.sourceId) ? 1 : 0);
  let best: T | null = null;
  for (const s of said) {
    if (isNothing(s.value) && !s.held) continue;
    if (!best) best = s;
    else {
      const by = rank(s) - rank(best) || s.observedAt.getTime() - best.observedAt.getTime() || (s.sourceId < best.sourceId ? 1 : -1);
      if (by > 0) best = s;
    }
  }
  return best;
}

export const isNothing = (v: unknown): boolean => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
export const sameValue = (a: unknown, b: unknown): boolean => (isNothing(a) && isNothing(b)) || canonical(a) === canonical(b);

export interface ExposureSeen {
  level: "exposed" | "restricted" | "internal";
  via: string;
  held: boolean;
  observedAt: Date;
}
/**
 * From where it can be reached, from all that was seen. What a person holds counts. Then the most open one that isn't
 * old: a gateway that somebody saw isn't undone by a scan from inside. Nothing, or only old news: unknown.
 */
export function exposureOf(seen: readonly ExposureSeen[], now: Date, staleDays: number): { level: Exposure; via: string } {
  const held = seen.filter((s) => s.held);
  const since = staleDays ? now.getTime() - staleDays * 86_400_000 : -Infinity;
  const counts = held.length ? held : seen.filter((s) => s.observedAt.getTime() >= since);
  for (const level of ["exposed", "restricted", "internal"] as const) {
    const those = counts.filter((s) => s.level === level).sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime());
    if (those.length) return { level, via: those.find((s) => s.via)?.via ?? "" };
  }
  return { level: "unknown", via: "" };
}

/** What to delete of a history, newest first in and out: those after the last so many, or before a date. */
export function tooOld<T extends { at: Date }>(changes: readonly T[], keep: { keep: "changes" | "months" | "all"; changes: number; months: number }, now: Date): T[] {
  if (keep.keep === "all") return [];
  const sorted = [...changes].sort((a, b) => b.at.getTime() - a.at.getTime());
  if (keep.keep === "changes") return sorted.slice(keep.changes);
  const since = new Date(now);
  since.setUTCMonth(since.getUTCMonth() - keep.months);
  return sorted.filter((c) => c.at < since);
}
