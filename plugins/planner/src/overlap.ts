import { type Span, touches } from "./days.ts";

// When spans of days are on top of each other, and how to draw them so.

export interface Overlap<T> extends Span {
  /** Everything that is part of it, the earliest first. */
  spans: T[];
  /** How many there are on the busiest day. */
  most: number;
}

/** The days with two or more spans. Days in a row are one overlap, also when what overlaps changes on the way. */
export function overlaps<T extends Span>(spans: T[]): Overlap<T>[] {
  const found: Overlap<T>[] = [];
  // How many there are only changes where one starts, or the day after one ends.
  const changes = [...new Set(spans.flatMap((s) => [s.from, s.to + 1]))].sort((a, b) => a - b);
  changes.forEach((from, i) => {
    const now = spans.filter((s) => s.from <= from && s.to >= from);
    if (now.length < 2) return;
    const to = changes[i + 1]! - 1;
    const last = found.at(-1);
    if (last?.to === from - 1) {
      last.to = to;
      last.most = Math.max(last.most, now.length);
      last.spans.push(...now.filter((s) => !last.spans.includes(s)));
    } else found.push({ from, to, spans: now, most: now.length });
  });
  for (const o of found) o.spans.sort((a, b) => a.from - b.from);
  return found;
}

/** In order, with the same ones put together when they overlap or follow each other. */
export function join<T extends Span>(spans: T[], same: (a: T, b: T) => boolean): T[] {
  const joined: T[] = [];
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const last = joined.findLast((j) => same(j, s));
    if (last && s.from <= last.to + 1) last.to = Math.max(last.to, s.to);
    else joined.push({ ...s });
  }
  return joined;
}

/** Which line each span goes on: the first with room for it, in the order given. */
export function lanes(spans: Span[]): number[] {
  const taken: Span[][] = [];
  return spans.map((s) => {
    const free = taken.findIndex((lane) => !lane.some((t) => touches(s, t)));
    const lane = free < 0 ? taken.length : free;
    (taken[lane] ??= []).push(s);
    return lane;
  });
}
