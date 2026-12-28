import type { FindingSummary, InboxReport } from "@flawtrail/plugin-kit";
import { type Day, dayOf, daysBetween, firstBy, fixedBy, type Promises } from "./dates.ts";
import { type Kept, of } from "./kept.ts";
import type { Severity } from "./protocol.ts";

// Where each report stands, and what somebody has to do about it next.

export interface Known {
  kept: Kept;
  item: InboxReport | null;
  /** The finding, when whoever looks works on it. */
  finding: FindingSummary | null;
}
export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

export const isOpen = (k: Kept) => k.told.step !== "closed" && k.told.step !== "fixed";
/** The last thing that either side wrote. */
const lastOf = (k: Kept, side: "them" | "us") => of(k, side).toSorted((a, b) => a.n - b.n).at(-1);
export const answered = (k: Kept) => of(k, "us").some((l) => !l.waits);
/** They wrote something since our last reply, and nobody has said that it needs none. */
const waitsForUs = (k: Kept) => {
  const asked = of(k, "them").filter((l) => l.kind !== "credit").reduce((n, l) => Math.max(n, l.n), 0);
  return asked > Math.max(lastOf(k, "us")?.seen ?? 0, k.handled ?? 0);
};
export const severityOf = (x: Pick<Known, "kept" | "finding">): Severity | null => {
  if (x.kept.told.severity) return x.kept.told.severity;
  const ours = x.finding?.severity;
  return ours && ours !== "info" ? ours : null;
};

/** The day that the reporter is to hear from us by, and why. Null when nothing is promised, or it is over. */
export function nextBy({ kept: k, finding }: Known, p: Promises): { day: Day; why: "first" | "next" } | null {
  if (!isOpen(k)) return null;
  if (!answered(k)) {
    const day = firstBy(p, dayOf(k.arrived), severityOf({ kept: k, finding }) ?? k.bad.severity);
    return day ? { day, why: "first" } : null;
  }
  return k.told.next ? { day: k.told.next, why: "next" } : null;
}
export const fixBy = (x: Known, p: Promises): Day | null => (isOpen(x.kept) ? fixedBy(p, dayOf(x.kept.arrived), severityOf(x)) : null);

export type Need = "deliver" | "first" | "answer" | "decide" | "fixed" | "close" | "next";
export interface Turn {
  need: Need;
  box: string;
  title: string;
  text: string;
  button: string;
  /** Smaller comes first. */
  rank: number;
}
const ago = (at: string, today: Day) => {
  const days = daysBetween(dayOf(at), today);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};
const near = (day: Day, today: Day) => {
  const left = daysBetween(today, day);
  return left < 0 ? `${-left} ${left === -1 ? "day" : "days"} late` : left === 0 ? "today at the latest" : left === 1 ? "tomorrow at the latest" : `within ${left} days`;
};
const SEVERE: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** The one next thing for a report, or null when nobody has to do anything now. */
export function turnOf(x: Known, p: Promises, today: Day): Turn | null {
  const { kept: k, item, finding } = x;
  const who = k.who || "The reporter";
  const by = nextBy(x, p);
  const promised = by ? near(by.day, today) : "";
  const turn = (need: Need, title: string, text: string, button: string, urgency: number): Turn => ({ need, box: k.box, title, text: text.replaceAll("..", "."), button, rank: urgency * 10 + SEVERE[severityOf(x) ?? k.bad.severity ?? "medium"] - (by && by.day < today ? 25 : 0) });
  if (of(k, "us").some((l) => l.waits)) return turn("deliver", k.title, "Your reply hasn't reached the page yet.", "See why", 0);
  if (isOpen(k) && !answered(k)) return turn("first", k.title, by ? `New from ${k.who || "somebody without a name"}. You promise a first response ${promised}.` : `New from ${k.who || "somebody without a name"}.`, "Read and reply", 1);
  if (waitsForUs(k)) return turn("answer", k.title, `${who} wrote ${ago(lastOf(k, "them")!.at, today)}.`, "Read and reply", 1);
  if (!isOpen(k)) return null;
  if (finding?.status === "resolved") return turn("fixed", k.title, `${finding.ref ?? "The finding"} is resolved. ${who} doesn't know yet.`, "Write to them", 2);
  if (finding?.status === "false_positive" || finding?.status === "risk_accepted" || item?.state === "dismissed") return turn("close", k.title, `${item?.state === "dismissed" ? "It was dismissed." : finding!.status === "risk_accepted" ? "You accepted the risk." : "It turned out to be a false positive."} ${who} doesn't know yet.`, "Write to them", 2);
  if (by && daysBetween(today, by.day) <= 1) return turn("next", k.title, `You told ${k.who || "the reporter"} that they'd hear from you ${promised}.`, "Write to them", 2);
  if (item?.state === "waiting") return turn("decide", k.title, "Waits in the inbox. Accept it as a finding, or close it.", "Decide", 3);
  return null;
}

/** How it stands, in a word or two. */
export function standing({ kept: k, item, finding }: Known): { word: string; tone: Tone } {
  if (k.told.step === "closed") return { word: k.same ? "Duplicate" : "Closed", tone: "neutral" };
  if (k.told.step === "fixed") return { word: "Fixed", tone: "success" };
  if (item?.state === "dismissed") return { word: "Dismissed", tone: "warning" };
  if (finding?.status === "resolved") return { word: "Resolved", tone: "success" };
  if (k.told.step === "confirmed") return { word: "Confirmed", tone: "info" };
  if (item?.state === "accepted") return { word: "Accepted", tone: "info" };
  return answered(k) ? { word: "In triage", tone: "info" } : { word: "New", tone: "info" };
}

export interface Numbers {
  waiting: number;
  /** In days, on average, of the reports of the last twelve months. Null when there is none. */
  firstReply: number | null;
  fix: number | null;
  real: { yes: number; of: number };
}
const average = (all: number[]) => (all.length ? Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 10) / 10 : null);
const DAY = 86_400_000;
export function numbers(all: Known[], turns: Turn[], now = Date.now()): Numbers {
  const recent = all.map((x) => x.kept).filter((k) => now - Date.parse(k.arrived) < 365 * DAY);
  const between = (from: string, to: string) => Math.max(0, (Date.parse(to) - Date.parse(from)) / DAY);
  const over = recent.filter((k) => !isOpen(k) || k.told.step === "confirmed");
  return {
    waiting: turns.length,
    firstReply: average(recent.flatMap((k) => of(k, "us").filter((l) => !l.waits && l.n === 1).map((l) => between(k.arrived, l.at)))),
    fix: average(recent.flatMap((k) => (k.told.fixedAt ? [between(k.arrived, k.told.fixedAt)] : []))),
    real: { yes: over.filter((k) => k.told.step !== "closed").length, of: over.length },
  };
}

/** The other reports that this one may repeat: the same place, or much the same title. */
export function similar(k: Kept, all: Kept[]): Kept[] {
  const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  const mine = words(k.title);
  const place = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").trim();
  const score = (o: Kept) => {
    const theirs = words(o.title);
    const both = [...mine].filter((w) => theirs.has(w)).length;
    return (both / Math.max(1, Math.min(mine.size, theirs.size))) * 2 + (k.where && o.where && k.where === o.where ? 1.5 : place(k.where) && place(k.where) === place(o.where) ? 0.5 : 0);
  };
  return all
    .filter((o) => o.box !== k.box && !o.same)
    .map((o) => ({ o, s: score(o) }))
    .filter((x) => x.s >= 1)
    .toSorted((a, b) => b.s - a.s)
    .slice(0, 3)
    .map((x) => x.o);
}
