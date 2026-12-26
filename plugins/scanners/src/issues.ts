import { escapeMarkdown, type ImportResultOutput, type PluginDefinition, type PluginIssue, type Flawtrail } from "@flawtrail/plugin-kit";

// What the three importers share: collecting what a scanner saw into one
// issue per problem, with every place it was seen, and keeping the text of
// scanned servers harmless.

export type Importer = NonNullable<PluginDefinition["importers"]>[string];
export type Severity = PluginIssue["severity"];

const RANK: Record<Severity, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };

export const worst = (a: Severity, b: Severity) => (RANK[a] >= RANK[b] ? a : b);

/** The CVSS classes: 9.0 and up is critical, and so on. */
export const severityOf = (score: number): Severity => (score >= 9 ? "critical" : score >= 7 ? "high" : score >= 4 ? "medium" : score > 0 ? "low" : "info");

// ── Text ──

/** Control characters, and invisible ones that can make text read differently from what it is. */
const INVISIBLE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** Text that may come from a scanned server, with an end. */
export function clean(text: string, max = 60_000): string {
  const t = text.replace(/\r\n?/g, "\n").replace(INVISIBLE, "").trim();
  return (t.length > max ? `${t.slice(0, max)}\n… ${t.length - max} more characters were left out.` : t).toWellFormed();
}

/** The same on one line, for titles and captions. */
export function oneLine(text: string, max = 300): string {
  const t = clean(text, max * 4).replace(/\s+/g, " ");
  return (t.length > max ? `${t.slice(0, max - 1)}…` : t).toWellFormed();
}

/** "192.0.2.10:443/tcp (www.example.com)", as Flawtrail's own importers write it. */
export function place(address: string, port = "", name = ""): string {
  return oneLine(`${address}${port && `:${port}`}${name && name !== address ? ` (${name})` : ""}`, 500);
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const were = (n: number, one: string) => `${plural(n, one)} ${n === 1 ? "was" : "were"}`;

export const cveLinks = (text: string): string[] => [...new Set(text.toUpperCase().match(/\bCVE-\d{4}-\d{4,7}\b/g))].slice(0, 50).map((id) => `https://www.cve.org/CVERecord?id=${id}`);
export const webLinks = (list: string[]): string[] => [...new Set(list.map((s) => s.trim()))].filter((s) => s.length < 2000 && /^https?:\/\/[^\s<>"]+$/i.test(s)).slice(0, 50);

export function readXml(flawtrail: Flawtrail, text: string) {
  try {
    return flawtrail.xml(text);
  } catch (e) {
    const { message } = e as Error;
    throw new Error(/valid XML/.test(message) ? `${message} If the scan was stopped halfway, the end of the file is missing.` : message);
  }
}

// ── Issues ──

/** What a problem is, wherever it was seen. */
export type About = Pick<PluginIssue, "title" | "description" | "impact" | "recommendation" | "references" | "cwe" | "cvss">;
export interface Seen {
  severity: Severity;
  where: string[];
  /** What the scanner saw there. */
  evidence?: { caption: string; text: string }[];
  /** What to read about it, on top of what the problem already lists. */
  references?: string[];
  confidence?: PluginIssue["confidence"];
}

/** Flawtrail keeps ten pieces of evidence for a finding. */
export const MAX_EVIDENCE = 10;
/** The most that Flawtrail takes from a plugin at once. */
const MAX_ISSUES = 5000;
const MAX_PLACES = 5000;

/** One issue for every rule. The first time it is seen decides the text, the worst place the severity. */
export class Issues {
  readonly #byRule = new Map<string, { about: About; severity: Severity; where: Set<string>; references: Set<string>; evidence: { caption: string; text: string }[]; seen: number; confidence: Seen["confidence"] }>();
  readonly #warnings: string[] = [];
  skipped = 0;

  add(rule: string, { severity, where, evidence = [], references = [], confidence }: Seen, about: () => About) {
    let issue = this.#byRule.get(rule);
    if (!issue) {
      const first = about();
      this.#byRule.set(rule, (issue = { about: first, severity, where: new Set(), references: new Set(first.references), evidence: [], seen: 0, confidence }));
    }
    issue.severity = worst(issue.severity, severity);
    // Sure in one place is sure enough.
    if (!confidence) issue.confidence = undefined;
    for (const w of where) if (w) issue.where.add(w);
    for (const link of references) issue.references.add(link);
    for (const e of evidence) if (issue.seen++ < MAX_EVIDENCE) issue.evidence.push({ caption: oneLine(e.caption), text: clean(e.text) });
  }

  warn(text: string) {
    this.#warnings.push(oneLine(text));
  }

  result(): ImportResultOutput {
    const all = [...this.#byRule].sort(([, a], [, b]) => RANK[b.severity] - RANK[a.severity]);
    if (all.length > MAX_ISSUES) {
      this.skipped += all.length - MAX_ISSUES;
      this.warn(`The file has ${all.length} different problems. Only the ${MAX_ISSUES} most severe were read.`);
    }
    return {
      issues: all.slice(0, MAX_ISSUES).map(([rule, { about, severity, where, references, evidence, seen, confidence }]) => {
        const more = seen - MAX_EVIDENCE + 1;
        return {
          ...about,
          description: escapeMarkdown(about.description ?? ""),
          impact: escapeMarkdown(about.impact ?? ""),
          recommendation: escapeMarkdown(about.recommendation ?? ""),
          references: [...references].slice(0, 100),
          rule: oneLine(rule, 200),
          title: oneLine(about.title) || "Problem without a name",
          severity,
          confidence,
          affected: [...where].slice(0, MAX_PLACES),
          evidence: more > 1 ? [...evidence.slice(0, -1), { caption: "More of the same", text: `What was seen in ${more} more places was left out. The places themselves are listed as affected.` }] : evidence,
        };
      }),
      skipped: this.skipped,
      warnings: this.#warnings.slice(0, 20),
    };
  }
}
