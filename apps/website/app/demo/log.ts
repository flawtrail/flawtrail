import { addressesIn, answerFrom, isAbout, timeIn, wallTime } from "@flawtrail/core";

// One day in the activity log of a test of a meter API, and the answer to "Was that you?".
// The rules are the app's own. The company, the people and what they ran are made up.

const DAY = "2026-12-08";
export const TARGET = "meter-api.nordlys.example";
export const ZONES = { oslo: "Europe/Oslo", utc: "UTC" } as const;
export type Zone = keyof typeof ZONES;
/** How close to the time that is asked about, as the app starts with. */
export const MINUTES = 15;

export const ENTRIES = [
  { from: "07:10", to: "07:52", who: "Recon agent", tool: "httpx", command: "httpx -l hosts.txt -title -status-code", target: `*.${TARGET}`, source: "203.0.113.40", outcome: "41 names, 3 hosts answer" },
  { from: "08:40", to: "08:55", who: "Aisha Rahman", tool: "Burp Repeater", command: "GET /v2/readings?meterId=NO-7055-2214", target: `https://${TARGET}/v2/readings`, source: "203.0.113.24", outcome: "Got household B's readings" },
  { from: "09:15", to: "11:25", who: "Jonas Berg", tool: "adb and jadx", command: "adb shell run-as no.nordlys.app", target: "no.nordlys.app (Android)", source: "Our own phone", outcome: "Refresh token in plain text" },
  { from: "13:05", to: "13:11", who: "Jonas Berg", tool: "Burp Intruder", command: "GET /v2/readings?pageSize=100000", target: `https://${TARGET}/v2/readings`, source: "203.0.113.25", outcome: "Server error, stopped after four requests" },
] as const;
export type Entry = (typeof ENTRIES)[number];

/** Minutes since midnight in Oslo, which is the clock of the log. */
export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** What the log says about a time on somebody's clock. Null as long as it isn't a time. */
export function askLog(time: string, zone: Zone) {
  const at = /^\d\d:\d\d$/.test(time) ? timeIn(ZONES[zone], `${DAY}T${time}`)?.at : undefined;
  if (!at) return null;
  const [day, here] = wallTime(ZONES.oslo, at).split("T") as [string, string];
  const minute = minutesOf(here) + (day > DAY ? 1440 : 0);
  const during = ENTRIES.filter((e) => minutesOf(e.from) <= minute + MINUTES && minutesOf(e.to) >= minute - MINUTES);
  const matching = during.filter((e) => [e.target, e.source].some((s) => isAbout(s, addressesIn(TARGET))));
  const { verdict } = answerFrom({ during: during.length, matching: matching.length, open: 0, minutes: MINUTES });
  return { verdict, here, minute, about: matching.length ? matching : during };
}
