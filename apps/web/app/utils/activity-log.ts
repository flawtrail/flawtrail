import { wallTime } from "@flawtrail/core";
import type { InternalApi } from "nitropack/types";

// The activity log of an engagement, as its page works with it.

export type LogItem = InternalApi["/api/engagements/:id/log"]["get"]["items"][number];
export type LogKnown = InternalApi["/api/engagements/:id/log/known"]["get"];

/** The reader's own time zone. */
export const myZone = (): string => clock().tz ?? "UTC";
/** Every time zone this browser knows, to choose from. */
export const allZones = (): string[] => ["UTC", ...Intl.supportedValuesOf("timeZone").filter((z) => z !== "UTC")];

/** "2026-12-04" and "14:05" on the reader's clock, or that of another place. */
export function wallParts(iso: string, zone = myZone()): { day: string; time: string } {
  const [day, time] = wallTime(zone, new Date(iso)).split("T") as [string, string];
  return { day, time };
}

const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** When it ended, with the day when that is another one. */
export function endOf(e: Pick<LogItem, "startedAt" | "endedAt">): string {
  if (!e.endedAt) return "";
  const [a, b] = [wallParts(e.startedAt), wallParts(e.endedAt)];
  return a.day === b.day ? b.time : `${shortDay(b.day)} ${b.time}`;
}

/** "a password, a cookie and a token" */
export const inWords = (words: string[]): string => words.join(", ").replace(/, ([^,]*)$/, " and $1");

/** An entry as it is sent back, with what changed. */
export function logBody(e: LogItem, changes: Partial<LogItem> = {}) {
  const { startedAt, endedAt, tool, command, source, target, account, description, output, outcome, tags, finding } = { ...e, ...changes };
  return { startedAt, endedAt, tool, command, source, target, account, description, output, outcome, tags, findingId: finding?.id ?? null };
}
