import type { Flawtrail } from "@flawtrail/plugin-kit";
import type { Credit, Ours, Rating, Report, Severity, State, Step, Theirs } from "./protocol.ts";

// What Letterbox keeps of each report. Storage that isn't about a finding is
// open to all of the plugin's own runs, so whoever asks first goes through
// access.ts.
//
//   report:<box>             where it stands, and which messages there are
//   letter:<box>:<id>:<i>    a message, in parts because a value has a limit
//   problem:<box>:<id>       a message on the server that can't be taken in
//   fetched                  how the last look at the page went

/** One message, or a note for the team that never leaves Flawtrail. */
export interface Line {
  id: string;
  side: "them" | "us" | "note";
  kind: Theirs["kind"] | Ours["kind"] | "note";
  /** Which one it is of that side, and the last one from the other side that had been read. 0 for a note. */
  n: number;
  seen: number;
  at: string;
  parts: number;
  /** Who wrote it, for ours: the reporter may only see the name of the team. */
  by?: string;
  files?: { name: string; size: number; /** Why Flawtrail couldn't keep it. */ refused?: string }[];
  /** Ours that hasn't arrived yet, and why. It is sent again as it is, before anything that comes after it. */
  waits?: string;
  /** The server said no to it, so it surely isn't there. */
  refused?: boolean;
  /** Theirs that is still on the server, because a file in it didn't fit here. */
  left?: boolean;
}
/** What we have said about it so far, and what is on its way. */
export interface Told {
  step?: Step;
  severity?: Severity;
  vector?: string;
  next?: string;
  publish?: string;
  fixedAt?: string;
}
export interface Kept {
  box: string;
  /** NE-2026-031. The server gives it. */
  number: string;
  /** When it arrived on the server. */
  arrived: string;
  title: string;
  where: string;
  /** "" when they didn't say. */
  who: string;
  email: string;
  language: string;
  bad: { severity: Severity | null; vector?: string; score?: number };
  /** Who signs what they write, and what replies are encrypted for. */
  hand: string;
  reply: string;
  lines: Line[];
  told: Told;
  credit?: Pick<Credit, "name" | "link">;
  /** The box of the report that this one repeats. */
  same?: string;
  /** The last thing they wrote that needs no reply, as somebody here said. */
  handled?: number;
}

/** The names of a report in Flawtrail's inbox. */
export const ruleOf = (box: string) => ({ rule: "report", group: box });

export const loadReport = (f: Flawtrail, box: string) => f.storage.get<Kept>(`report:${box}`);
export const saveReport = (f: Flawtrail, k: Kept) => f.storage.set(`report:${k.box}`, k);
/** The newest 5,000 first. */
export const allReports = async (f: Flawtrail) => (await f.storage.list<Kept>("report:", "shared")).map((r) => r.value);

const PART = 15_000;
/** In pieces that can be stored. A character that takes two places stays whole: half of one can't be. */
export function inParts(text: string, most = PART): string[] {
  const parts: string[] = [];
  for (let at = 0; at < text.length; ) {
    let end = Math.min(at + most, text.length);
    if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1]!)) end--;
    parts.push(text.slice(at, end));
    at = end;
  }
  return parts;
}
const partOf = (box: string, id: string, i: number) => `letter:${box}:${id}:${i}`;
/** How many parts it became. */
export async function saveText(f: Flawtrail, box: string, id: string, content: unknown): Promise<number> {
  const parts = inParts(JSON.stringify(content));
  await Promise.all(parts.map((p, i) => f.storage.set(partOf(box, id, i), p)));
  return parts.length;
}
export async function dropText(f: Flawtrail, box: string, line: Pick<Line, "id" | "parts">): Promise<void> {
  await Promise.all(Array.from({ length: line.parts }, (_, i) => f.storage.delete(partOf(box, line.id, i))));
}
export type Content = Report | Theirs | Ours | { kind: "note"; text: string };
/** Everything in one conversation, by the id of each message. */
export async function loadTexts(f: Flawtrail, k: Kept): Promise<Map<string, Content>> {
  const all = new Map((await f.storage.list<string>(`letter:${k.box}:`, "shared")).map((r) => [r.key, r.value]));
  return new Map(k.lines.flatMap((l) => {
    const parts = Array.from({ length: l.parts }, (_, i) => all.get(partOf(k.box, l.id, i)));
    return parts.length && parts.every((p) => typeof p === "string") ? [[l.id, JSON.parse(parts.join("")) as Content] as const] : [];
  }));
}
export const loadText = async (f: Flawtrail, box: string, line: Line) => JSON.parse((await Promise.all(Array.from({ length: line.parts }, (_, i) => f.storage.get<string>(partOf(box, line.id, i))))).join("")) as Content;

export async function forget(f: Flawtrail, k: Kept): Promise<void> {
  for (const line of k.lines) await dropText(f, k.box, line);
  await f.storage.delete(`report:${k.box}`);
}

/**
 * One at a time for each report: two people can answer while the schedule
 * brings in something new, and each letter needs a number of its own.
 */
export async function alone<T>(f: Flawtrail, box: string, work: (k: Kept) => Promise<T>): Promise<T> {
  const key = `lock:${box}`;
  const mine = f.uuid();
  for (let tried = 0; !(await f.storage.add(key, mine, { ttl: 150 })); tried++) {
    if (tried === 20) throw new Error("Somebody else is working on this report right now. Try again in a moment.");
    await f.sleep(400);
  }
  try {
    const k = await loadReport(f, box);
    if (!k) throw new Error("This report has been deleted.");
    return await work(k);
  } finally {
    if ((await f.storage.get(key)) === mine) await f.storage.delete(key);
  }
}

export const ratingOf = (f: Flawtrail, bad: Rating): Kept["bad"] => {
  if (bad.by === "word") return { severity: bad.severity };
  const score = bad.by === "cvss" ? f.cvss(bad.vector) : null;
  return score ? { severity: score.severity === "info" ? null : score.severity, vector: score.vector, score: score.score } : { severity: null };
};
const after = (told: Told, { step, score, next, publish, at }: State): Told => ({
  ...told,
  ...(step && { step }),
  ...(step === "fixed" && { fixedAt: at }),
  ...(score && { severity: score.severity, vector: score.vector }),
  ...(next && { next }),
  ...(publish && { publish }),
});

/** From everything we have said, in its order. */
export async function toldIn(f: Flawtrail, k: Kept): Promise<Told> {
  let told: Told = {};
  for (const line of of(k, "us").filter((l) => l.kind === "state").toSorted((a, b) => a.n - b.n)) told = after(told, (await loadText(f, k.box, line)) as State);
  return told;
}

export const of = <T extends Line["side"]>(k: Pick<Kept, "lines">, side: T) => k.lines.filter((l) => l.side === side);
const highest = (lines: Line[]) => Math.max(0, ...lines.map((l) => l.n));
/** Where the next letter of ours stands in the conversation. */
export const place = (k: Kept) => ({ n: highest(of(k, "us")) + 1, seen: highest(of(k, "them")) });
/** Whether something they wrote never came: a number is missing, and only the server can have kept it. */
export function hasGap(k: Kept): boolean {
  const numbers = new Set(of(k, "them").map((l) => l.n));
  const last = Math.min(highest(of(k, "them")), 10_000);
  return numbers.size < last;
}
/** Both sides as one conversation: a reply stands after what it answers, whatever the two clocks say. Notes stand by their time. */
export function inOrder(k: Kept): Line[] {
  const [a, b] = [of(k, "us"), of(k, "them")].map((side) => side.toSorted((x, y) => x.n - y.n)) as [Line[], Line[]];
  const all: Line[] = [];
  while (a.length && b.length) {
    const [x, y] = [a[0]!, b[0]!];
    all.push((x.seen >= y.n ? b : y.seen >= x.n || x.at <= y.at ? a : b).shift()!);
  }
  all.push(...a, ...b);
  for (const note of of(k, "note")) {
    const next = all.findIndex((l) => l.at > note.at);
    all.splice(next < 0 ? all.length : next, 0, note);
  }
  return all;
}

/** A message that stays on the server, because it can't be read or doesn't fit. */
export interface Problem {
  box: string;
  id: string;
  number: string;
  at: string;
  why: string;
}
const problemKey = (p: Pick<Problem, "box" | "id">) => `problem:${p.box}:${p.id}`;
export const allProblems = async (f: Flawtrail) => (await f.storage.list<Problem>("problem:", "shared")).map((p) => p.value);
export const saveProblem = (f: Flawtrail, p: Problem) => f.storage.set(problemKey(p), p);
export const dropProblem = (f: Flawtrail, p: Pick<Problem, "box" | "id">) => f.storage.delete(problemKey(p));

/** How the last look at the page went. */
export interface Fetched {
  /** When it answered last. */
  at: string | null;
  /** Why it didn't, the last time. */
  error: string;
  /** What is wrong with what visitors get. */
  warnings: string[];
  version: string;
  /** When the page was published, as its server says. */
  published: string | null;
  /** Reports wait there, because the inbox is full. */
  full: boolean;
}
export const loadFetched = async (f: Flawtrail): Promise<Fetched> => (await f.storage.get<Fetched>("fetched")) ?? { at: null, error: "", warnings: [], version: "", published: null, full: false };
export const saveFetched = (f: Flawtrail, s: Fetched) => f.storage.set("fetched", s);
