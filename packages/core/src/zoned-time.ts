// What a clock on the wall says somewhere, as a moment. A customer writes "our
// alert went off at 14:05", so the time zone decides which 14:05 that was.

/** Whether this is a time zone that computers here know, such as Europe/Oslo or UTC. */
export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const formats = new Map<string, Intl.DateTimeFormat>();
/** How far the clocks there are ahead of UTC at a moment, in milliseconds. */
function aheadAt(zone: string, at: number): number {
  let f = formats.get(zone);
  if (!f) formats.set(zone, (f = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}

export interface ZonedTime {
  at: Date;
  /** The clocks were set back, so they showed this twice that night. `at` is the first of the two. */
  again: Date | null;
}

/** "2026-12-04T14:05" (or with a space, and seconds) on the clocks of a time zone. Null when there is no such time, also when they were set forward past it. */
export function timeIn(zone: string, wall: string): ZonedTime | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(wall.trim());
  if (!m || !isZone(zone)) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0)) as [number, number, number, number, number, number];
  const utc = Date.UTC(y, mo - 1, d, h, mi, s);
  const read = new Date(utc);
  if (h > 23 || mi > 59 || s > 59 || read.getUTCMonth() !== mo - 1 || read.getUTCDate() !== d) return null;
  // The clocks are never set by more than a day, so both sides of a change are among these.
  const found = [...new Set([aheadAt(zone, utc - 86_400_000), aheadAt(zone, utc + 86_400_000)])]
    .map((ahead) => utc - ahead)
    .filter((at) => aheadAt(zone, at) === utc - at)
    .sort((a, b) => a - b);
  return found.length ? { at: new Date(found[0]!), again: found[1] === undefined ? null : new Date(found[1]) } : null;
}

/** What the clocks there show at a moment, as an input for a date and time takes it: "2026-12-04T14:05". */
export function wallTime(zone: string, at: Date): string {
  return new Date(Math.floor(at.getTime() / 1000) * 1000 + aheadAt(zone, at.getTime())).toISOString().slice(0, 16);
}

/** What somebody writes when they mean a time, as "14:05": also 1405, 9, 9.30, 14h05 and 2:05 pm. Null when it is none. */
export function readClock(text: string): string | null {
  const m = /^(\d{1,2})(?:\s?[:.h]\s?(\d{2})|(\d{2}))?\s*(?:([ap])\.?m\.?)?$/i.exec(text.trim());
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? m[3] ?? 0);
  if (m[4]) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (m[4].toLowerCase() === "p" ? 12 : 0);
  }
  return hour > 23 || minute > 59 ? null : `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
