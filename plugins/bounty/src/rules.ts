import type { Flawtrail } from "@flawtrail/plugin-kit";
import { line } from "../../shared/src/text.ts";
import { NO_PROGRAMME, programmeOf, who } from "./kept.ts";
import { formOf, placeOf, type Programme } from "./platform.ts";
import { lines } from "./words.ts";

// The rules of a programme that decide how somebody may test, each in a field of
// its own. The platforms only have them somewhere in a long text, so a person
// or an agent that has read it fills them in. Everybody on the engagement and
// every agent reads them, so there is no place for a password in here.

/** With an engagement, as "rules". */
export interface Rules {
  /** The programme they belong to. Another one has other rules. */
  programme: string;
  headers: string[];
  rate: string;
  scanning: string;
  accounts: string;
  never: string[];
  link: string;
  by: string;
  at: string;
}
export type GivenRules = { engagement: string } & Partial<Pick<Rules, "headers" | "rate" | "scanning" | "accounts" | "never" | "link">>;

const nameOf = (p: Programme) => `${p.platform}:${p.id}`;
export const rulesOf = (rules: Rules | null | undefined, programme: Programme): Rules | null => (rules?.programme === nameOf(programme) ? rules : null);
export const readRules = async (flawtrail: Flawtrail, engagement: string, programme: Programme): Promise<Rules | null> => rulesOf(await flawtrail.storage.get<Rules>("rules", { engagement }), programme);

// ── Nothing secret ──

/** How keys and tokens of well-known services start, and what only comes with a sign-in. */
const KNOWN = [/\b(?:gh[pousr]_|github_pat_|glpat-|xox[abeoprs]-|sk-|[rs]k_live_|npm_|AIza|hf_)[\w-]{10,}/, /\bA(?:KI|SI)A[A-Z0-9]{12,}/, /\beyJ[\w-]{8,}\.[\w-]{8,}/, /-----BEGIN /, /\b(?:bearer|basic)\s+(?=\S*[\d+/=])\S{8,}/i, /:\/\/[^\s/@]+:[^\s/@]+@/];
/** Long and without any sense, as only a computer writes: capitals, small letters and digits, or hex. */
const RANDOM = /\b(?=[A-Za-z\d+=]*[a-z])(?=[A-Za-z\d+=]*[A-Z])(?=[A-Za-z\d+=]*\d)[A-Za-z\d+=]{24,}|\b[\da-f]{32,}\b/;
/** A header that signs somebody in, with something in it. */
const SIGNS_IN = /^(?:(?:set-)?cookie|(?:proxy-)?authorization|[\w-]*(?:token|secret|password|api-?key|session)[\w-]*)\s*:\s*\S/i;
/** "password: hunter2", "token = …", "the PIN is 1234". */
const SAID = /\b(?:password|passwd|pwd|passphrase|passcode|pin|token|secret|api[ _-]?key)\s*(is\b|[:=])\s*(\S+)/gi;
/** "aisha@kelpie.example / hunter2" */
const AFTER_NAME = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+\s*[:/|]\s*([^\s@]+)$/;
const isWord = (text: string) => /^[\p{L}.,;:()'’"“”-]+$/u.test(text);

/** Whether a text has something in it that would let somebody sign in. */
export const hasSecret = (text: string): boolean =>
  // What stands under "Password:" belongs to it.
  text.replace(/([:=])\s*\n\s*/g, "$1 ").split("\n").some((l) => {
    if (KNOWN.some((k) => k.test(l)) || RANDOM.test(l)) return true;
    // "password: ask Aisha" says where it is. "password: hunter2" says what it is.
    if ([...l.matchAll(SAID)].some(({ 0: said, 1: how, 2: word = "", index }) => !isWord(word) || (how!.toLowerCase() !== "is" && !l.slice(index + said.length).trim()))) return true;
    const after = AFTER_NAME.exec(l)?.[1];
    return !!after && !isWord(after);
  });
const secretLink = (href: string) => KNOWN.some((k) => k.test(href)) || /[?&#](?:[\w-]*(?:token|secret|password|api_?key|auth|session)|key|sig)=/i.test(href);

export async function recordRules(flawtrail: Flawtrail, { engagement, ...given }: GivenRules) {
  const programme = await programmeOf(flawtrail, engagement);
  if (!programme) throw new Error(NO_PROGRAMME);
  const before = await readRules(flawtrail, engagement, programme);
  // An agent gives what it found, and the rest stays. In the window everything is there, so an empty field is empty.
  const keep = flawtrail.person?.agent ? before : null;
  const list = (all: string[] | undefined, old: string[] = []) => all?.map((one) => line(one, 300)).filter(Boolean) ?? old;
  const rules: Rules = {
    programme: nameOf(programme),
    headers: list(given.headers, keep?.headers),
    rate: given.rate === undefined ? (keep?.rate ?? "") : line(given.rate, 200),
    scanning: given.scanning ?? keep?.scanning ?? "",
    accounts: given.accounts === undefined ? (keep?.accounts ?? "") : lines(given.accounts),
    never: list(given.never, keep?.never),
    link: given.link === undefined ? (keep?.link ?? "") : given.link.trim(),
    by: who(flawtrail),
    at: new Date().toISOString(),
  };
  if (rules.headers.some((h) => SIGNS_IN.test(h)) || [...rules.headers, rules.rate, rules.accounts, ...rules.never].some(hasSecret)) throw new Error("Something here looks like a password, a token or a key, so nothing was saved. Everybody on the engagement and every agent reads this. Write where it is kept instead.");
  const odd = rules.headers.find((h) => !/^[\w!#$%&'*+.^`|~-]+\s*:\s*\S/.test(h));
  if (odd) throw new Error(`Write a header as its name and value, like X-Bug-Bounty: aisha. “${line(odd, 60)}” isn't one.`);
  if (rules.link && URL.parse(rules.link)?.protocol !== "https:") throw new Error("The link to the rules has to start with https://.");
  if (secretLink(rules.link)) throw new Error("The link to the rules has something in it that lets people sign in, so nothing was saved. Take that part out.");
  if (!saysHow(rules) && !rules.link) {
    await flawtrail.storage.delete("rules", { engagement });
    return { message: before ? "The rules are empty now." : "There was nothing to save." };
  }
  await flawtrail.storage.set("rules", rules, { engagement });
  return { message: "Saved. Everybody on the engagement sees these rules, and agents get them before they test." };
}
/** More than where they are. */
export const saysHow = ({ headers, rate, scanning, accounts, never }: Rules): boolean => !!(headers.length || rate || scanning || accounts || never.length);

export async function reviewRules(flawtrail: Flawtrail, input: GivenRules) {
  const programme = await programmeOf(flawtrail, input.engagement);
  if (!programme) throw new Error(NO_PROGRAMME);
  const rules = await readRules(flawtrail, input.engagement, programme);
  const page = programme.platform === "other" ? programme.href : programme.href || formOf(programme);
  const { headers = [], rate = "", scanning = "", accounts = "", never = [], link = page } = rules ?? {};
  const filled = Object.fromEntries(Object.entries({ headers, rate, scanning, accounts, never, link }).filter(([, v]) => v.length));
  return {
    input: { ...filled, ...input },
    notes: [
      { tone: "info" as const, text: `Copy these from the rules on ${placeOf(programme)}. Leave empty what they don’t say.` },
      { tone: "warning" as const, text: "Never write a password, a token or a key here. Everybody on the engagement and every agent reads this." },
    ],
  };
}

/** For agents, by names that say what each one is. */
export const tellRules = ({ headers, rate, scanning, accounts, never, link, by, at }: Rules) => ({
  ...(headers.length && { sendTheseHeaders: headers }),
  ...(rate && { highestRequestRate: rate }),
  ...(scanning && { automatedScanning: scanning }),
  ...(accounts && { accountsToUse: accounts }),
  ...(never.length && { never }),
  ...(link && { link }),
  savedBy: by,
  savedAt: at,
});
