import type { Severity } from "./protocol.ts";

// Days as "2026-12-27", and what the page promises about them. The same rules
// as on the page itself (docs/PAGE.md in flawtrail/vdp).

export type Day = string;
const MS = 86_400_000;
const at = (day: Day) => Date.parse(`${day}T00:00:00Z`);
export const dayOf = (time: string): Day => time.slice(0, 10);
export const today = (): Day => dayOf(new Date().toISOString());
export const plusDays = (day: Day, days: number): Day => dayOf(new Date(at(day) + days * MS).toISOString());
export const daysBetween = (from: Day, to: Day) => Math.round((at(to) - at(from)) / MS);

/** What a page says about time, as it is written there. */
export interface Promises {
  first?: string | Partial<Record<Severity, string>>;
  updates?: string;
  fixed?: Partial<Record<Severity, unknown>>;
  /** 12-25 for every year, 2027-03-26 for once. */
  holidays: string[];
  /** Announcements that somebody is away. The same two ways to write a day. */
  away: { from: string; until: string }[];
}

function inPeriod({ from, until }: { from: string; until: string }, day: Day): boolean {
  if (from.length > 5) return day >= from && day <= until;
  const short = day.slice(5);
  return from <= until ? short >= from && short <= until : short >= from || short <= until;
}
const isOff = (p: Promises, day: Day) => p.holidays.some((h) => h === day || h === day.slice(5)) || p.away.some((a) => inPeriod(a, day));

/** The last day of "3 working days" from a day on. Null when it says something else, such as "the next release". */
export function lastDay(from: Day, span: unknown, p: Promises): Day | null {
  const m = typeof span === "string" ? /^([1-9]\d{0,2}) (hour|day|working day|week|month)s?$/.exec(span.trim().toLowerCase()) : null;
  if (!m) return null;
  const n = Number(m[1]);
  if (m[2] === "hour") return plusDays(from, Math.ceil(n / 24));
  if (m[2] === "day") return plusDays(from, n);
  if (m[2] === "week") return plusDays(from, 7 * n);
  if (m[2] === "month") {
    const [y, month, d] = from.split("-").map(Number) as [number, number, number];
    // The 31st of a shorter month is its last day.
    const end = new Date(Date.UTC(y, month - 1 + n + 1, 0));
    return dayOf(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), Math.min(d, end.getUTCDate()))).toISOString());
  }
  let day = from;
  // Not for ever, also when somebody is away all year.
  for (let left = n, tried = 0; left > 0 && tried < 1000; tried++) {
    day = plusDays(day, 1);
    const weekday = new Date(at(day)).getUTCDay();
    if (weekday && weekday < 6 && !isOff(p, day)) left--;
  }
  return day;
}

/** For a severity. When nobody has rated it, the page promises what it does for the least severe. */
const forSeverity = (promised: Promises["first"], severity: Severity | null): string | undefined =>
  typeof promised === "string" ? promised : severity ? promised?.[severity] : (promised?.low ?? promised?.medium ?? promised?.high ?? promised?.critical);
export const firstBy = (p: Promises, arrived: Day, severity: Severity | null) => lastDay(arrived, forSeverity(p.first, severity), p);
export const fixedBy = (p: Promises, arrived: Day, severity: Severity | null) => (severity ? lastDay(arrived, p.fixed?.[severity], p) : null);
export const updateBy = (p: Promises, from: Day) => lastDay(from, p.updates, p);

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** From page.yaml as data. Whatever isn't as expected promises nothing: the page's server has checked it. */
export function promisesOf(page: unknown): Promises {
  const { response, holidays, messages } = isObject(page) ? page : {};
  const r = isObject(response) ? response : {};
  return {
    ...(typeof r.first === "string" || isObject(r.first) ? { first: r.first as Promises["first"] } : {}),
    ...(typeof r.updates === "string" ? { updates: r.updates } : {}),
    ...(isObject(r.fixed) ? { fixed: r.fixed } : {}),
    holidays: Array.isArray(holidays) ? holidays.filter((h) => typeof h === "string") : [],
    away: Array.isArray(messages) ? messages.filter((m): m is { from: string; until: string } => isObject(m) && m.kind === "away" && typeof m.from === "string" && typeof m.until === "string") : [],
  };
}
