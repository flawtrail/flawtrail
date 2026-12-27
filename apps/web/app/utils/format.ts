import { dayZone } from "@flawtrail/core";
import { $t, appLocale } from "./text";

// Dates and times render on the server and again in the browser. Both use the
// same clock while the page hydrates: the server's render time, in the
// reader's time zone (remembered in a cookie; see plugins/clock.ts). After
// that the clock ticks, so "5 min ago" stays true.

export interface Clock {
  now: number;
  tz: string | undefined;
}

export function clock(): Clock {
  const state = tryUseNuxtApp() ? useState<Clock | undefined>("sk-clock").value : undefined;
  return { now: state?.now ?? Date.now(), tz: state?.tz };
}

type When = string | Date | number;
const toDate = (v: When) => (v instanceof Date ? v : new Date(v));

/** Calendar date as YYYY-MM-DD in the reader's time zone. A day without a time is that day everywhere. */
export function dayKey(value: When, tz = clock().tz): string {
  const d = toDate(value);
  return d.toLocaleDateString("en-CA", { timeZone: dayZone(d) ?? tz });
}

/** When a day ("2026-12-25") begins or ends for the reader. Null when there is no such day. */
export function dayEdge(day: string, edge: "start" | "end", tz = clock().tz): Date | null {
  const utc = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  if (Number.isNaN(utc)) return null;
  const midnight = edge === "start" ? utc : utc + 86_400_000;
  // How far the reader's clock is ahead then. Once more, because the clocks may change in between.
  const ahead = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - at;
  };
  const start = midnight - ahead(midnight - ahead(midnight));
  return new Date(edge === "start" ? start : start - 1);
}

/** Whole calendar days from today to the date (negative in the past). */
export function daysFrom(value: When): number {
  const c = clock();
  return Math.round((Date.parse(dayKey(value, c.tz)) - Date.parse(dayKey(c.now, c.tz))) / 86_400_000);
}

export function formatDate(value: When, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }): string {
  const d = toDate(value);
  return d.toLocaleDateString(appLocale(), { ...options, timeZone: dayZone(d) ?? clock().tz });
}

/** "14:05" */
export function formatTime(value: When): string {
  return toDate(value).toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit", timeZone: clock().tz });
}

/** From one day to another: "6 Jan – 10 Jan". The options are those of the last day. */
export const formatDates = (start: When, end: When, options?: Intl.DateTimeFormatOptions): string => (start === end ? formatDate(end, options) : `${formatDate(start)} – ${formatDate(end, options)}`);

/** "just now", "5 min ago", "yesterday", "3 Dec". */
export function timeAgo(value: string | Date | null | undefined): string {
  if (!value) return "";
  const d = toDate(value);
  const c = clock();
  const s = (c.now - d.getTime()) / 1000;
  if (s < 45) return $t("app.time.now");
  if (s < 3600) return $t("app.time.minutesAgo", { count: Math.round(s / 60) });
  if (s < 86_400) return $t("app.time.hoursAgo", { count: Math.round(s / 3600) });
  if (s < 2 * 86_400) return new Intl.RelativeTimeFormat(appLocale(), { numeric: "auto" }).format(-1, "day");
  if (s < 7 * 86_400) return formatDate(d, { weekday: "long" });
  const sameYear = dayKey(d, c.tz).slice(0, 4) === dayKey(c.now, c.tz).slice(0, 4);
  return formatDate(d, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

export function fullDate(value: string | Date | null | undefined): string {
  if (!value) return "";
  const d = toDate(value);
  if (dayZone(d)) return formatDate(d, { day: "numeric", month: "long", year: "numeric" });
  return d.toLocaleString(appLocale(), { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: clock().tz });
}

/** Only for texts that aren't in the language files yet: a text with a number in it has its own plural forms there. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
}

export function partOfDay(): "morning" | "afternoon" | "evening" {
  const c = clock();
  const h = Number(new Date(c.now).toLocaleTimeString("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: c.tz }));
  return h < 5 ? "evening" : h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}
