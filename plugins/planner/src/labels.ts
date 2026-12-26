import type { Span } from "./days.ts";
import { lanes } from "./overlap.ts";

// Where a bar goes, with its words above it. They stay as wide as the bar, and
// only take more room when it is too short for what people look for, such as the
// code. That is never cut off or written over what comes next: that moves to the
// next line instead.

/** A bar and its words, in pixels. */
export interface Labelled extends Span {
  /** What always has to fit: the code, or the first words. */
  least: number;
}
export interface Placed {
  lane: number;
  /** Where the words begin. "end": at the last day, for a bar at the end of the time shown. */
  words: "start" | "end";
}

/** Between the words of two bars on one line. */
const AIR = 8;

/** `width`: of all the time shown, in pixels. */
export function placeLabels(bars: Labelled[], shown: Span, width: number): Placed[] {
  const day = width / (shown.to - shown.from + 1);
  const placed = bars.map((b) => {
    const from = Math.max(b.from, shown.from);
    const to = Math.min(b.to, shown.to);
    const more = Math.max(0, Math.ceil((b.least + AIR) / day) - (to - from + 1));
    // The words end with the last day, so there they need no air.
    const atEnd = (shown.to - from + 1) * day < b.least && from - more >= shown.from;
    return atEnd ? { words: "end" as const, needs: { from: from - more, to } } : { words: "start" as const, needs: { from, to: to + more } };
  });
  const lane = lanes(placed.map((p) => p.needs));
  return placed.map((p, i) => ({ lane: lane[i]!, words: p.words }));
}
