import type { EvidenceItem, FindingDetail, Flawtrail } from "@flawtrail/plugin-kit";
import type { Check, Form } from "./kept.ts";
import { type Asset, covers, cweName, type Platform, type Programme, sameCwe, type Weakness } from "./platform.ts";
import { ago, daysBetween, type Severity } from "./words.ts";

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
const isFile = (e: EvidenceItem) => e.kind === "image" || e.kind === "file";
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
  /** The programme's own ones that fit, so an agent can choose. */
  assets: string[];
  weaknesses: string[];
  chosen: { weakness: Weakness | null; asset: Asset | null };
  files: number;
}

const byName = <T extends { name: string }>(all: T[], wanted: string): T | null => all.find((x) => x.name.toLowerCase() === wanted.toLowerCase()) ?? null;

function weaknessFor(all: Weakness[], wanted: string, cwe: string): { chosen: Weakness | null; near: Weakness[] } {
  const named = wanted ? (byName(all, wanted) ?? all.find((w) => sameCwe(w.cwe, wanted)) ?? null) : null;
  if (named) return { chosen: named, near: [] };
  const same = all.filter((w) => sameCwe(w.cwe, cwe));
  const words = `${wanted}`.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  return { chosen: wanted ? null : (same[0] ?? null), near: [...same, ...all.filter((w) => words.some((word) => w.name.toLowerCase().includes(word)))].slice(0, 10) };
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
  const weakness = weaknessFor(kinds, pick("weakness", ""), f.cwe);

  const filled: Filled = {
    title: pick("title", f.title),
    text: pick("text", compose(f, evidence, separate)),
    impact: separate ? pick("impact", f.impact) : "",
    severity: pick("severity", f.severity) as Severity,
    // Where they have a list, only what is on it goes along.
    weakness: weakness.chosen?.name ?? pick("weakness", kinds.length ? "" : cweName(f.cwe)),
    asset: asset?.name ?? (wantedAsset || (inside.length ? "" : (f.affected[0] ?? ""))),
  };

  const files = outside(evidence).filter(isFile).length;
  const last = checks[0];
  const missing = [
    !f.steps.trim() && !(given.text ?? form?.text) && "The steps to do it again are empty.",
    !f.impact.trim() && !(given.impact ?? form?.impact ?? given.text ?? form?.text) && "Nobody has written what somebody could do with it (impact).",
    !outside(evidence).length && "There is no proof with the finding: a request with its answer, a picture or the output of a tool.",
    shut && `${shut.name} is out of scope.${shut.note ? ` They say: ${shut.note.slice(0, 200)}` : ""}`,
    !shut && inside.length > 0 && !asset && (targets.length ? `${targets[0]} isn’t in their scope. Choose an asset from their list.` : "Choose which of their assets it is about."),
    kinds.length > 0 && !weakness.chosen && "Choose one of their weaknesses.",
  ].filter((m): m is string => !!m);
  const notes: Prepared["notes"] = [
    ...(last && !last.works ? [{ tone: "warning" as const, text: `It didn’t work any more when ${last.by} checked it ${ago(last.at, now)}.` }] : []),
    ...(!last || daysBetween(last.at, now) >= o.checkAfter ? [{ tone: "warning" as const, text: last ? `It was last seen working ${ago(last.at, now)}. Try it again first.` : "Nobody has noted a check of whether it still works." }] : []),
    ...(TELLING.test(filled.text) ? [{ tone: "warning" as const, text: "A request in the text has a cookie, a token or a key in it. Take it out if they don’t need it." }] : []),
    ...(rules?.state && !/open|in.progress|public/i.test(rules.state) ? [{ tone: "warning" as const, text: `The programme says it is “${rules.state}”, so it may not take reports now.` }] : []),
    ...(form?.text && f.updatedAt > form.at ? [{ tone: "info" as const, text: `The finding changed after ${form.by} wrote this text.` }] : []),
  ];
  return {
    form: filled,
    missing,
    notes,
    assets: asset ? [] : inside.slice(0, CHOICES).map((a) => a.name),
    weaknesses: weakness.chosen ? [] : (weakness.near.length ? weakness.near : kinds.slice(0, CHOICES)).map((w) => w.name),
    chosen: { weakness: weakness.chosen, asset },
    files,
  };
}

/** Files can't be sent along by a program. */
export const filesLeft = (files: number): string => (files === 1 ? "the picture or file" : `the ${files} pictures and files`);
