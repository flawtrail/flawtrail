// Days as whole numbers: 0 is 1 January 1970. A test window has no hours, so
// counting days leaves time zones and daylight saving out of every sum.

export type Day = number;

/** From the first day to the last one, both included. */
export interface Span {
  from: Day;
  to: Day;
}

const DAY_MS = 86_400_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Further away than this, a date without its year could be read as the wrong one. */
const NEAR = 180;

const date = (day: Day) => new Date(day * DAY_MS);

/** The day of "2027-01-12" or of an ISO time in UTC; null for anything else, 30 February too. */
export function toDay(text: unknown): Day | null {
  const found = typeof text === "string" ? /^(\d{4}-\d\d-\d\d)(?:T[\d:.]+Z)?$/.exec(text) : null;
  if (!found) return null;
  const day = Date.parse(`${found[1]}T00:00:00Z`) / DAY_MS;
  return isoDay(day) === found[1] ? day : null;
}

/** "2027-01-12", or "" for what isn't a day. */
export const isoDay = (day: Day): string => (Number.isFinite(day) ? date(day).toISOString().slice(0, 10) : "");

/** The day it is where this person is. Late in the evening that isn't always the day in UTC. */
export const today = (now = new Date()): Day => Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS;

/** 0 is Monday, 6 is Sunday. */
export const weekday = (day: Day): number => (((day + 3) % 7) + 7) % 7;
export const monday = (day: Day): Day => day - weekday(day);

export const touches = (a: Span, b: Span): boolean => a.from <= b.to && b.from <= a.to;

export interface Month extends Span {
  name: string;
  year: number;
}
/** The months in a span, cut off at its ends. */
export function monthsIn({ from, to }: Span): Month[] {
  const months: Month[] = [];
  for (let day = from; day <= to; ) {
    const d = date(day);
    const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / DAY_MS;
    months.push({ from: day, to: Math.min(next - 1, to), name: MONTHS[d.getUTCMonth()]!, year: d.getUTCFullYear() });
    day = next;
  }
  return months;
}

export const dayOfMonth = (day: Day): number => date(day).getUTCDate();

/**
 * "12–16 January", "28 January – 3 February". The year is there when a day is
 * far from `now`, and always without `now`.
 */
export function spanText({ from, to }: Span, now?: Day): string {
  const [a, b] = [date(from), date(to)];
  const month = (d: Date) => MONTHS[d.getUTCMonth()]!;
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear();
  const year = (d: Date) => (now === undefined || Math.abs(from - now) > NEAR || Math.abs(to - now) > NEAR ? ` ${d.getUTCFullYear()}` : "");
  const last = `${b.getUTCDate()} ${month(b)}${year(b)}`;
  if (from === to) return last;
  if (sameYear && month(a) === month(b)) return `${a.getUTCDate()}–${last}`;
  return `${a.getUTCDate()} ${month(a)}${sameYear ? "" : year(a)} – ${last}`;
}
