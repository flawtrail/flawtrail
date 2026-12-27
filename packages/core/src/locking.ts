// Locking an old engagement away with a passphrase, and deleting parts of one after a
// time. How it is done: docs/ARCHITECTURE.md, "Locking away".

/**
 * "": as usual. locking and unlocking: the worker is at it. locked: only the encrypted
 * file is left. reading: opened for a day, and locked again after that.
 */
export type LockState = "" | "locking" | "locked" | "unlocking" | "reading";
/** While nothing it holds can be read. */
export const isAway = (lock: string): boolean => lock === "locked" || lock === "unlocking";

/** How long an engagement that was opened for reading stays open. */
export const READING_HOURS = 24;
/** A passphrase that nobody typed back in this time counts for nothing. */
export const PASSPHRASE_MINUTES = 60;

/** Which engagements can be locked away: those whose report is delivered. */
export const canBeLockedAway = (status: string): boolean => status === "delivered" || status === "closed";

// ── The passphrase ──
// Letters and digits nobody mixes up on paper: 31, a prime number, so the last one of
// each group can tell every single wrong letter and every two that changed places.

const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
export const PASSPHRASE_GROUPS = 7;
export const PASSPHRASE_GROUP = 5;
/** 1/5 modulo 31, for the check letter in fifth place. */
const FIFTH = 25;

/** Five letters: four at random, about 20 bits, and one that checks them and their place in the row. */
export function passphraseGroup(at: number, random: readonly number[]): string {
  const sum = random.slice(0, PASSPHRASE_GROUP - 1).reduce((s, n, i) => s + (i + 1) * (n % LETTERS.length), at + 1);
  const check = (((-sum * FIFTH) % LETTERS.length) + LETTERS.length) % LETTERS.length;
  return [...random.slice(0, PASSPHRASE_GROUP - 1), check].map((n) => LETTERS[n % LETTERS.length]).join("");
}
export const PASSPHRASE_LETTERS = LETTERS.length;

/** As it is written down, however somebody typed it. */
export function tidyPassphrase(typed: string): string {
  const letters = typed.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return letters.match(new RegExp(`.{1,${PASSPHRASE_GROUP}}`, "gu"))?.join("-") ?? "";
}

/** What is wrong with a passphrase before anybody tries it, so a slip of the pen isn't taken for a wrong one. */
export function passphraseProblem(typed: string): string | null {
  const groups = tidyPassphrase(typed).split("-").filter(Boolean);
  const wrong = groups.findIndex((g, at) => {
    if (g.length !== PASSPHRASE_GROUP) return at < groups.length - 1;
    const n = [...g].map((c) => LETTERS.indexOf(c));
    return n.includes(-1) || n.reduce((s, x, i) => s + (i + 1) * x, at + 1) % LETTERS.length !== 0;
  });
  if (wrong !== -1) return `Group ${wrong + 1}, "${groups[wrong]}", isn't as it was written down. Compare it letter by letter.`;
  const all = PASSPHRASE_GROUPS * PASSPHRASE_GROUP;
  const there = groups.join("").length;
  if (there !== all) return `The passphrase has ${PASSPHRASE_GROUPS} groups of ${PASSPHRASE_GROUP}. ${there < all ? "Something is missing." : "This is too long."}`;
  return null;
}

// ── What is in the file ──

/** How much was locked away. Numbers only. */
export interface LockedContents {
  findings: number;
  evidence: number;
  files: number;
  /** Of those files, as they were uploaded. */
  fileBytes: number;
  /** Files whose content was gone from the storage already. */
  missing: number;
  comments: number;
  notes: number;
  versions: number;
  reports: number;
}
export const NOTHING_LOCKED: LockedContents = { findings: 0, evidence: 0, files: 0, fileBytes: 0, missing: 0, comments: 0, notes: 0, versions: 0, reports: 0 };

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : more}`;
/** "12 findings, 30 pieces of evidence, 24 files", without what there is none of. */
export function lockedWords(c: Partial<LockedContents>): string[] {
  const all: [number | undefined, string, string?][] = [
    [c.findings, "finding"],
    [c.evidence, "piece of evidence", "pieces of evidence"],
    [c.files, "file"],
    [c.comments, "comment"],
    [c.notes, "note"],
    [c.versions, "earlier version of a text", "earlier versions of texts"],
    [c.reports, "delivered report"],
  ];
  return all.flatMap(([n, one, more]) => (n ? [many(n, one, more)] : []));
}

// ── Deleting after a time ──

export const CLEAN_UPS = {
  evidence: { label: "Evidence", help: "Screenshots, requests, tool output and other files on findings and on what was reported to the inbox. The delivered PDFs stay, with the pictures printed in them." },
  comments: { label: "Comments, notes and drafts", help: "Discussions, the journal, and earlier versions of the findings." },
  activity: { label: "Details in the activity log", help: "The log keeps who did what kind of thing and when. Names of findings and everything else in it go." },
  engagement: { label: "The whole engagement", help: "Everything about it: findings, reports, evidence and the engagement itself. Also when it is locked away. Not while findings are still open." },
  remind: { label: "Remind to lock it away", help: "Deletes nothing. Locking away needs somebody to keep the passphrase, so the lead and the administrators are asked to do it." },
} as const;
export type CleanUp = keyof typeof CLEAN_UPS;
export const CLEAN_UP_KEYS = Object.keys(CLEAN_UPS) as CleanUp[];
export const isCleanUp = (v: string): v is CleanUp => Object.hasOwn(CLEAN_UPS, v);
/** The longest time somebody can choose: ten years. */
export const CLEAN_UP_MONTHS_MAX = 120;
/** Nothing is deleted that wasn't announced for so many days, and once more so many days before. */
export const CLEAN_UP_NOTICE_DAYS = 30;
export const CLEAN_UP_REMINDER_DAYS = 7;
/** The longest one engagement can be kept past its time, from today: three years. Then somebody decides again. */
export const KEEP_MONTHS_MAX = 36;

export interface CleanUpRule {
  /** 0: never. */
  months: number;
  what: CleanUp[];
}
/** The time that counts for an engagement: its customer's, or else the organisation's. */
export function cleanUpRule(org: { cleanUpMonths: number; cleanUpWhat: readonly string[] }, customer: { cleanUpMonths: number | null; cleanUpWhat: readonly string[] } | null): CleanUpRule {
  const from = customer && customer.cleanUpMonths !== null ? customer : org;
  const what = CLEAN_UP_KEYS.filter((k) => from.cleanUpWhat.includes(k));
  // With the whole engagement goes everything else.
  return { months: from.cleanUpMonths ?? 0, what: what.includes("engagement") ? what.filter((k) => k === "engagement" || k === "remind") : what };
}

export interface CleanUpState {
  status: string;
  lock: string;
  deliveredAt: Date | null;
  keepUntil: Date | null;
  done: readonly string[];
  doneAt: Date | null;
}
/** What is to be deleted of an engagement, and the first day on which it could be. Null when there is nothing. */
export function cleanUpFor(e: CleanUpState, rule: CleanUpRule): { what: CleanUp[]; from: Date } | null {
  if (!rule.months || !e.deliveredAt || !canBeLockedAway(e.status)) return null;
  // Delivered again since: there can be new evidence.
  const done = e.doneAt && e.doneAt > e.deliveredAt ? e.done : [];
  // What is locked away can only go as a whole.
  const what = rule.what.filter((k) => !done.includes(k) && (!e.lock || k === "engagement"));
  if (!what.length) return null;
  const due = monthsAfter(e.deliveredAt, rule.months);
  return { what, from: e.keepUntil && e.keepUntil > due ? e.keepUntil : due };
}

/** The same day so many months later, or the last one of that month. */
export function monthsAfter(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}

/** "Evidence and details in the activity log" */
export function cleanUpWords(what: readonly string[]): string {
  const labels = CLEAN_UP_KEYS.filter((k) => what.includes(k)).map((k) => CLEAN_UPS[k].label);
  const text = new Intl.ListFormat("en-GB").format(labels.map((l, i) => (i ? l[0]!.toLowerCase() + l.slice(1) : l)));
  return text;
}
