// When people can't be booked for a test. Only what somebody who plans needs:
// the dates, and which of these it is. Sick leave isn't one of them, and there
// is nowhere to write a reason: both are about somebody's health, and many
// countries have strict rules for that.

export const AWAY_KINDS = {
  holiday: { label: "Holiday", named: false, icon: "sun" },
  /** The name says which: "DEF CON". */
  conference: { label: "Conference", named: true, icon: "presentation" },
  training: { label: "Training", named: true, icon: "graduation-cap" },
} as const;
export type AwayKind = keyof typeof AWAY_KINDS;
export const AWAY_KIND_KEYS = Object.keys(AWAY_KINDS) as [AwayKind, ...AwayKind[]];
export const isAwayKind = (kind: string): kind is AwayKind => Object.hasOwn(AWAY_KINDS, kind);

/** How long it stays after it has ended. */
export const AWAY_KEPT_DAYS = 30;
export const AWAY_MAX_DAYS = 366;
export const AWAY_NAME_MAX = 60;
/** Per person. */
export const AWAY_MAX = 100;

const DAY_MS = 86_400_000;

/** Whole days, the last one included: "2027-08-05" to "2027-08-08". */
export interface Away {
  kind: AwayKind;
  /** "" without one. */
  name: string;
  start: string;
  end: string;
}

export const awayTitle = ({ kind, name }: Pick<Away, "kind" | "name">): string => name || AWAY_KINDS[kind].label;

/** After somebody's name: "is on holiday", "is at DEF CON". */
export function awayText({ kind, name }: Pick<Away, "kind" | "name">): string {
  if (kind === "holiday") return "on holiday";
  if (name) return `at ${name}`;
  return kind === "conference" ? "at a conference" : "in training";
}

/** What is wrong with it, as a name under errors.away in the language files; "" when it is fine. */
export function awayProblem({ kind, name, start, end }: Away): "" | "noName" | "backwards" | "tooLong" {
  if (name && !AWAY_KINDS[kind].named) return "noName";
  if (end < start) return "backwards";
  return Date.parse(end) - Date.parse(start) >= AWAY_MAX_DAYS * DAY_MS ? "tooLong" : "";
}

/** In order, with the same ones put together when they overlap or follow each other. */
export function joinAway(all: Away[]): Away[] {
  const joined: Away[] = [];
  for (const { kind, name, start, end } of [...all].sort((a, b) => (a.start < b.start ? -1 : 1))) {
    const last = joined.findLast((a) => a.kind === kind && a.name === name);
    if (last && Date.parse(start) <= Date.parse(last.end) + DAY_MS) last.end = last.end > end ? last.end : end;
    else joined.push({ kind, name, start, end });
  }
  return joined;
}
