// How a report leaves: the password on its PDFs, and links for people without an account.

export const PDF_PASSWORD_MODES = ["never", "choose", "always"] as const;
/** For the whole installation: never, each engagement decides, or always. */
export type PdfPasswordMode = (typeof PDF_PASSWORD_MODES)[number];

/** Whether the PDFs of an engagement have a password. What nobody knows counts as yes: the safe side. */
export const pdfIsProtected = (mode: string, chosen: boolean): boolean => (mode === "choose" ? chosen : mode !== "never");

export const PDF_PASSWORD_MIN = 14;
export const PDF_PASSWORD_MAX = 100;

/** What people start with, and what a guesser therefore starts with too. */
const USUAL = ["password", "passord", "passwort", "qwerty", "asdfgh", "letmein", "welcome", "velkommen", "secret", "hemmelig", "pentest", "penetration", "security", "report", "rapport", "confidential"];

/** How many characters only repeat the one before, or go on from it: aaaa, 1234, dcba. */
function predictable(text: string): number {
  let n = 0;
  let before = NaN;
  for (let i = 1; i < text.length; i++) {
    const step = text.charCodeAt(i) - text.charCodeAt(i - 1);
    if (step === before && Math.abs(step) <= 1) n++;
    before = step;
  }
  return n;
}

/**
 * Why a password that somebody wrote for the PDFs isn't good enough, or null. Whoever has
 * the file can guess as fast as their computer goes, and nobody can lock them out.
 * `names`: the engagement, its customer and so on, which stand on the cover.
 */
export function pdfPasswordProblem(password: string, names: string[] = []): string | null {
  if (password.length < PDF_PASSWORD_MIN) return `Use at least ${PDF_PASSWORD_MIN} characters. Four words that have nothing to do with each other are a good start.`;
  if (password.length > PDF_PASSWORD_MAX) return `Use at most ${PDF_PASSWORD_MAX} characters.`;
  // Programs for PDFs disagree about how other letters are written down, and then the right password doesn't open the file.
  if (!/^[\x20-\x7e]+$/.test(password)) return "Use only letters from A to Z, digits and common signs. Other letters don't work in every PDF program.";
  if (password !== password.trim()) return "Leave out the space at the start or the end. It gets lost when somebody copies it.";
  const plain = password.toLowerCase();
  const words = [...USUAL, ...names.flatMap((n) => [n, ...n.split(/[^\p{L}\p{N}]+/u)]).map((n) => n.toLowerCase().trim())].filter((w) => w.length >= 4).sort((a, b) => b.length - a.length);
  const own = words.reduce((left, word) => left.replaceAll(word, ""), plain);
  if (own.length < 8) return "This is close to a common password, or to the name of the customer or the test. Add words of another kind.";
  if (new Set(own).size < 6 || predictable(own) > own.length / 3) return "Too much of this repeats or counts up. Use something less regular.";
  return null;
}

/** How long a link to a report works, in days, unless somebody chooses otherwise. */
export const REPORT_LINK_DAYS = 14;
/** The longest anybody can let one work. */
export const REPORT_LINK_DAYS_MAX = 90;

/** What a link to a report depends on. Dates are ISO 8601 where they come from the API. */
export interface ReportLinkFacts {
  createdAt: Date | string;
  expiresAt: Date | string;
  endedAt: Date | string | null;
  /** The engagement's status. */
  status: string;
  /** Whoever made it still has an account here. */
  makerActive: boolean;
}
export interface ReportLinkRules {
  /** The organisation has links. */
  on: boolean;
  /** The longest one may work, in days. */
  days: number;
}
/** open: it works. ended: somebody ended it. expired: its time is over. The others can come back. */
export type ReportLinkState = "open" | "ended" | "expired" | "off" | "undelivered" | "orphaned";

const DAY = 86_400_000;

/** Its own date, or sooner when the organisation has made the longest time shorter since. */
export const reportLinkEnds = (link: Pick<ReportLinkFacts, "createdAt" | "expiresAt">, rules: Pick<ReportLinkRules, "days">): Date =>
  new Date(Math.min(new Date(link.expiresAt).getTime(), new Date(link.createdAt).getTime() + rules.days * DAY));

/** Whether a link works now, and if not, why. Only the team hears why. */
export function reportLinkState(link: ReportLinkFacts, rules: ReportLinkRules, now = Date.now()): ReportLinkState {
  if (link.endedAt) return "ended";
  if (reportLinkEnds(link, rules).getTime() <= now) return "expired";
  if (!rules.on) return "off";
  // As for system owners: a report that is taken back to be written again can't be read.
  if (link.status !== "delivered" && link.status !== "closed") return "undelivered";
  return link.makerActive ? "open" : "orphaned";
}
