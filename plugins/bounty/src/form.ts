import type { EvidenceItem, FindingDetail, Flawtrail } from "@flawtrail/plugin-kit";
import type { Check, Form } from "./kept.ts";
import { type Asset, covers, cweName, type Platform, type Programme, sameCwe, sameTitle, type Weakness } from "./platform.ts";
import { ago, daysBetween, quote, type Severity } from "./words.ts";

// The platform's form, filled in from the finding: the write-up and the proof
// that is already in Flawtrail become the text of the report, and what the
// programme's own list says decides whether the asset and weakness are right.

/** How much of one request or answer goes into the text. */
const PROOF = 6_000;
const LONGEST = 60_000;

const part = (title: string, text: string) => (text.trim() ? `## ${title}\n\n${text.trim()}` : "");
const shorten = (text: string) => (text.length > PROOF ? `${text.slice(0, PROOF).toWellFormed()}\n[the rest is left out]` : text);
/** A fence that the text itself can't close. */
function fenced(text: string, language = ""): string {
  const marks = "`".repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((m) => m.length + 1)));
  return `${marks}${language}\n${shorten(text).trimEnd()}\n${marks}`;
}
/** Somebody's own words, with the lines where they put them. */
const words = (text: string) => shorten(text).trim().replace(/(\S)[ \t]*\n(?=[ \t]*\S)/g, "$1  \n");
const proofOf = (e: EvidenceItem): string => {
  const shown = e.kind === "http" ? [e.request && fenced(e.request, "http"), e.response && fenced(e.response, "http")] : [e.text && (e.kind === "note" ? words(e.text) : fenced(e.text))];
  const texts = shown.filter(Boolean);
  return texts.length ? [e.caption && `**${e.caption}**`, ...texts].filter(Boolean).join("\n\n") : "";
};
/** What no program can send: people add it on the platform themselves. */
export const isFile = (e: EvidenceItem): boolean => e.kind === "image" || e.kind === "file";
/** Internal evidence is for the team only. */
const outside = (evidence: EvidenceItem[]) => evidence.filter((e) => !e.internal);

/** `separate`: the platform has a field of its own for the impact. */
export function compose(f: FindingDetail, evidence: EvidenceItem[], separate: boolean): string {
  const shown = outside(evidence);
  const proof = shown.map(proofOf).filter(Boolean).join("\n\n");
  const name = shown.every((e) => e.kind !== "note") ? "Requests and answers" : "Evidence";
  return [part("Summary", f.description), part("Steps to reproduce", f.steps), part(name, proof), separate ? "" : part("Impact", f.impact), part("How to fix it", f.recommendation), part("References", f.references.map((r) => `- ${r}`).join("\n"))].filter(Boolean).join("\n\n").slice(0, LONGEST).toWellFormed();
}

/** What a request in the text may give away. */
const TELLING = /^(?:cookie|set-cookie|authorization|x-[a-z-]*(?:token|key|auth)[a-z-]*|[a-z-]*api-key):[ \t]*\S/im;

/** A line that starts like a note for the team. What is in a request or an answer doesn't count. */
const FOR_US = [/^[^\w\n]*(TODO\b.*)$/m, /^[ \t]*(?:#{1,6} |[-*] |\*\*)*((?:to-?do|internal(?: notes?)?|notes? to self|status|next steps?|open questions?)\b[ \t]*(?:\*\*)?(?::.*)?)$/im];
function noteIn(text: string): string {
  const prose = text.replace(/^(`{3,})[^\n]*\n[\s\S]*?^\1$/gm, "");
  return FOR_US.map((r) => r.exec(prose)?.[1]?.trim()).find(Boolean) ?? "";
}

export interface Filled {
  title: string;
  text: string;
  impact: string;
  severity: Severity;
  weakness: string;
  asset: string;
}
export interface Prepared {
  form: Filled;
  /** What the platform would ask for, or what a good report needs. */
  missing: string[];
  /** What people should know before it goes out. */
  notes: { tone: "info" | "warning"; text: string }[];
  /** The programme's own ones to choose from: those that fit, and the whole list where nothing does. */
  assets: string[];
  weaknesses: string[];
  /** Their weaknesses that fit, the best first, when nobody gave one of their names. */
  near: string[];
  chosen: { weakness: Weakness | null; asset: Asset | null };
  /** The pictures and files that go along, by their ids. */
  files: string[];
}

const byName = <T extends { name: string }>(all: T[], wanted: string): T | null => all.find((x) => x.name.toLowerCase() === wanted.toLowerCase()) ?? null;

const NEAR = 8;
const SMALL_WORDS = new Set(["the", "and", "any", "can", "for", "from", "with", "not", "other"]);
const wordsOf = (text: string) => sameTitle(text).split(" ").filter((w) => w.length > 2 && !SMALL_WORDS.has(w));
/** How many of these words are in its name, also as the start of one: "cookie" in "Cookies". */
const hits = (w: Weakness, words: string[]) => words.filter((word) => ` ${sameTitle(w.name)}`.includes(` ${word}`)).length;
const list = (all: Weakness[]) => all.slice(0, NEAR).map((w) => w.name).join(", ");

/** Their name for the vulnerability. Only a name of theirs is sure. A CWE, or a few words that fit a single one, make a guess that is said out loud. */
function weaknessFor(all: Weakness[], wanted: string, f: Pick<FindingDetail, "title" | "cwe">): { chosen: Weakness | null; near: Weakness[]; unsure: string } {
  const named = all.find((w) => sameTitle(w.name) === sameTitle(wanted));
  if (named || !all.length) return { chosen: named ?? null, near: [], unsure: "" };
  const words = wordsOf(`${wanted} ${f.title}`);
  const best = (some: Weakness[]) => some.map((w) => ({ w, n: hits(w, words) })).sort((a, b) => b.n - a.n).map(({ w }) => w);

  const cwe = wanted || f.cwe;
  const same = best(all.filter((w) => sameCwe(w.cwe, cwe)));
  if (same.length === 1) return { chosen: same[0]!, near: same, unsure: `“${same[0]!.name}” is their weakness for ${cweName(cwe)}, so that is filled in. Choose another if it fits better.` };
  if (same.length) return { chosen: same[0]!, near: same, unsure: `They have ${same.length} weaknesses for ${cweName(cwe)}: ${list(same)}. “${same[0]!.name}” is filled in. Choose another if it fits better.` };

  const mine = wordsOf(wanted);
  const fits = mine.length ? all.filter((w) => hits(w, mine) === mine.length) : [];
  if (fits.length === 1) return { chosen: fits[0]!, near: fits, unsure: `“${wanted}” isn’t one of their weaknesses. “${fits[0]!.name}” comes close, so that is filled in.` };
  const alike = best(all.filter((w) => hits(w, mine.length ? mine : words)));
  const near = (alike.length ? alike : best(all.filter((w) => sameCwe(w.cwe, f.cwe)))).slice(0, NEAR);
  return { chosen: null, near, unsure: `${wanted ? `“${wanted}” isn’t one of their weaknesses.` : "Choose one of their weaknesses."}${near.length ? ` These come close: ${list(near)}.` : ""}` };
}

const CHOICES = 20;

export async function prepare(flawtrail: Flawtrail, o: { finding: FindingDetail; programme: Programme; form: Form | null; checks: Check[]; platform: Platform | null; given?: Partial<Record<keyof Filled, string>>; checkAfter: number; now: string }): Promise<Prepared> {
  const { finding: f, programme, form, checks, platform, given = {}, now } = o;
  const separate = programme.platform === "hackerone";
  const [evidence, rules, kinds] = await Promise.all([flawtrail.evidence.list(f.id), platform?.rules(programme) ?? null, platform?.weaknesses(programme) ?? []]);
  const pick = (key: keyof Filled, own: string) => (given[key] ?? form?.[key] ?? own).trim();

  const inside = rules?.inside ?? [];
  const wantedAsset = pick("asset", "");
  const targets = wantedAsset ? [wantedAsset] : f.affected;
  const asset = byName(inside, wantedAsset) ?? inside.find((a) => targets.some((t) => covers(a.name, t))) ?? null;
  const shut = asset ? null : ((rules?.outside ?? []).find((a) => targets.some((t) => covers(a.name, t))) ?? null);
  const weakness = weaknessFor(kinds, pick("weakness", ""), f);

  const filled: Filled = {
    title: pick("title", f.title),
    text: pick("text", compose(f, evidence, separate)),
    impact: separate ? pick("impact", f.impact) : "",
    severity: pick("severity", f.severity) as Severity,
    // Where they have a list, only what is on it goes along. Without one the CWE is for whoever fills in their form.
    weakness: weakness.chosen?.name ?? pick("weakness", kinds.length || platform?.handIn ? "" : cweName(f.cwe)),
    asset: asset?.name ?? (wantedAsset || (inside.length ? "" : (f.affected[0] ?? ""))),
  };

  const last = checks[0];
  const forUs = noteIn(`${filled.text}\n${filled.impact}`);
  const missing = [
    !f.steps.trim() && !(given.text ?? form?.text) && "The steps to do it again are empty.",
    !f.impact.trim() && !(given.impact ?? form?.impact ?? given.text ?? form?.text) && "Nobody has written what somebody could do with it (impact).",
    !outside(evidence).length && "There is no proof with the finding: a request with its answer, a picture or the output of a tool.",
    shut && `${shut.name} is out of scope.${shut.note ? ` They say: ${shut.note.slice(0, 200)}` : ""}`,
    !shut && inside.length > 0 && !asset && (targets.length ? `${targets[0]} isn’t in their scope. Choose an asset from their list.` : "Choose which of their assets it is about."),
    !weakness.chosen && weakness.unsure,
  ].filter((m): m is string => !!m);
  const notes: Prepared["notes"] = [
    ...(last && !last.works ? [{ tone: "warning" as const, text: `It didn’t work any more when ${last.by} checked it ${ago(last.at, now)}.` }] : []),
    ...(!last || daysBetween(last.at, now) >= o.checkAfter ? [{ tone: "warning" as const, text: last ? `It was last seen working ${ago(last.at, now)}. Try it again first.` : "Nobody has noted a check of whether it still works." }] : []),
    ...(TELLING.test(filled.text) ? [{ tone: "warning" as const, text: "A request in the text has a cookie, a token or a key in it. Take it out if they don’t need it." }] : []),
    ...(forUs ? [{ tone: "warning" as const, text: `${quote(forUs, 60)} looks like a note for the team, and they read all of this. Such notes belong in a comment on the finding (add_comment).` }] : []),
    ...(rules?.state && !/open|in.progress|public/i.test(rules.state) ? [{ tone: "warning" as const, text: `The programme says it is “${rules.state}”, so it may not take reports now.` }] : []),
    ...(form?.text && f.updatedAt > form.at ? [{ tone: "info" as const, text: `The finding changed after ${form.by} wrote this text.` }] : []),
    ...(weakness.chosen && weakness.unsure ? [{ tone: "info" as const, text: weakness.unsure }] : []),
  ];
  return {
    form: filled,
    missing,
    notes,
    assets: asset ? [] : inside.slice(0, CHOICES).map((a) => a.name),
    weaknesses: (!weakness.chosen ? [...new Set([...weakness.near, ...kinds])] : weakness.near.length > 1 ? weakness.near : []).map((w) => w.name),
    near: weakness.near.map((w) => w.name),
    chosen: { weakness: weakness.chosen, asset },
    files: outside(evidence).filter(isFile).map((e) => e.id),
  };
}

export const filesLeft = (files: number): string => (files === 1 ? "the picture or file" : `the ${files} pictures and files`);
