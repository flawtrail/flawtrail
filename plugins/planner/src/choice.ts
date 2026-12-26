import { type Span, toDay } from "./days.ts";

// What people choose on the screen. The backend checks it again: a call can
// hold anything.

export interface Choice {
  group: "people" | "engagements";
  weeks: number;
}
/** How much to show, and how far one step goes: part of it, so people keep their place. */
export const RANGES = [
  { weeks: 4, step: 2, label: "4 weeks", short: "4 wk" },
  { weeks: 13, step: 6, label: "3 months", short: "3 mo" },
  { weeks: 26, step: 13, label: "6 months", short: "6 mo" },
];
export const USUAL: Choice = { group: "people", weeks: 13 };

/** More than the screen ever asks for. */
const MAX_DAYS = 370;

const field = (v: unknown, key: string): unknown => (v && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined);

export function readChoice(v: unknown): Choice | null {
  const [group, weeks] = [field(v, "group"), field(v, "weeks")];
  if ((group !== "people" && group !== "engagements") || !RANGES.some((r) => r.weeks === weeks)) return null;
  return { group, weeks: weeks as number };
}

export function readSpan(v: unknown): Span | null {
  const from = toDay(field(v, "from"));
  const to = toDay(field(v, "to"));
  return from !== null && to !== null && from <= to && to - from <= MAX_DAYS ? { from, to } : null;
}
