import { escapeMarkdown, type ImportResultOutput, type PluginDefinition, type PluginIssue } from "@flawtrail/plugin-kit";
import { withoutSecrets } from "./secrets.ts";

// What the importers share: collecting what a scanner saw into one issue per
// problem, with every place it was seen, and keeping the text of scanned
// servers harmless.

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

/** A page without its query, which has another payload in every scan, and without a login. */
export const page = (url: string): string => oneLine(url.split(/[?#]/, 1)[0]!.replace(/^([a-z]+:\/\/)[^/@]*@/i, "$1"), 500);

/** The first CWE in a text such as "CWE-79" or "79,80". */
export const cweOf = (text: string): number | undefined => Number(/(?:^|cwe[-_: ]*|[^\w.-])0*(\d{1,5})(?![\w.])/i.exec(text)?.[1]) || undefined;

const BASE = new Set(["AV", "AC", "AT", "PR", "UI", "S", "C", "I", "A", "VC", "VI", "VA", "SC", "SI", "SA"]);
/** The CVSS vector in a text such as "7.5 (AV:N/AC:L/PR:N/…)", without what changes over time. Nothing for version 2. */
export function vectorOf(text: string, version3 = "3.1"): string | undefined {
  const [, version, metrics = ""] = /(?:CVSS:([34]\.\d)\/)?(AV:[A-Z](?:\/[A-Z]{1,3}:[A-Za-z]{1,8}){7,40})/.exec(text) ?? [];
  // Many leave the version out. The names of the metrics tell 4.0 from 3.
  const known = version ?? (metrics.includes("/AT:") ? "4.0" : metrics.includes("/PR:") ? version3 : "");
  return known ? `CVSS:${known}/${metrics.split("/").filter((m) => BASE.has(m.split(":", 1)[0]!)).join("/")}` : undefined;
}

// ── Issues ──

export interface Evidence {
  caption: string;
  text?: string;
  request?: string;
  response?: string;
}
/** What a problem is, wherever it was seen. */
export type About = Pick<PluginIssue, "title" | "description" | "impact" | "recommendation" | "references" | "cwe" | "cvss">;
export interface Seen {
  severity: Severity;
  where: string[];
  /** What the scanner saw there. */
  evidence?: Evidence[];
  /** What to read about it, on top of what the problem already lists. */
  references?: string[];
  confidence?: PluginIssue["confidence"];
}

/** Flawtrail keeps ten pieces of evidence for a finding. */
export const MAX_EVIDENCE = 10;
/** The most that Flawtrail takes from a plugin at once. */
const MAX_ISSUES = 5000;
const MAX_PLACES = 5000;

const pieces = (e: Evidence) => (e.text ? 1 : 0) + (e.request || e.response ? 1 : 0);
const harmless = (text: string | undefined) => text && withoutSecrets(clean(text));
/** Flawtrail takes 60,000 characters, and * and _ become two. */
const markdown = (text = "") => escapeMarkdown(clean(text, 25_000));

/** A long list as evidence, in pieces that fit. */
export function pages(caption: string, entries: string[], between = "\n", max = MAX_EVIDENCE): Evidence[] {
  const out: string[] = [];
  let left = 0;
  for (const e of entries) {
    if (out.length && out.at(-1)!.length + e.length < 50_000) out[out.length - 1] += between + e;
    else if (out.length < max) out.push(e);
    else left++;
  }
  if (left) out[out.length - 1] += `${between}… ${left} more were left out.`;
  return out.map((text, i) => ({ caption: out.length > 1 ? `${caption} (${i + 1} of ${out.length})` : caption, text }));
}

/** One issue for every rule. The first time it is seen decides the text, the worst place the severity. */
export class Issues {
  readonly #byRule = new Map<string, { rule: string; group: string; about: About; severity: Severity; where: Set<string>; references: Set<string>; evidence: Evidence[]; pieces: number; more: number; confidence: Seen["confidence"] }>();
  readonly #warnings: string[] = [];
  skipped = 0;

  /** `group` sets apart what has the same rule and still isn't the same problem. */
  add(rule: string, { severity, where, evidence = [], references = [], confidence }: Seen, about: () => About, group = "") {
    const key = group ? `${rule}\n${group}` : rule;
    let issue = this.#byRule.get(key);
    if (!issue) {
      const first = about();
      this.#byRule.set(key, (issue = { rule, group, about: first, severity, where: new Set(), references: new Set(first.references), evidence: [], pieces: 0, more: 0, confidence }));
    }
    issue.severity = worst(issue.severity, severity);
    // Sure in one place is sure enough.
    if (!confidence) issue.confidence = undefined;
    for (const w of where) if (w) issue.where.add(w);
    for (const link of references) issue.references.add(link);
    for (const e of evidence) {
      if (issue.more || issue.pieces + pieces(e) > MAX_EVIDENCE) issue.more++;
      else if (pieces(e)) {
        issue.pieces += pieces(e);
        issue.evidence.push({ caption: oneLine(withoutSecrets(e.caption)), text: harmless(e.text), request: harmless(e.request), response: harmless(e.response) });
      }
    }
  }

  /** Counts what wasn't imported, and says why. */
  leave(count: number, one: string, why: string) {
    if (!count) return;
    this.skipped += count;
    this.warn(`${were(count, one)} left out: ${why}.`);
  }

  warn(text: string) {
    this.#warnings.push(oneLine(text));
  }

  result(): ImportResultOutput {
    const all = [...this.#byRule.values()].sort((a, b) => RANK[b.severity] - RANK[a.severity]);
    if (all.length > MAX_ISSUES) {
      this.skipped += all.length - MAX_ISSUES;
      this.warn(`The file has ${all.length} different problems. Only the ${MAX_ISSUES} most severe were read.`);
    }
    return {
      issues: all.slice(0, MAX_ISSUES).map(({ rule, group, about, severity, where, references, evidence, more, confidence }) => ({
        ...about,
        description: markdown(about.description),
        impact: markdown(about.impact),
        recommendation: markdown(about.recommendation),
        references: [...references].slice(0, 100),
        rule: oneLine(rule, 200),
        group: group ? oneLine(group) : undefined,
        title: oneLine(about.title) || "Problem without a name",
        severity,
        confidence,
        affected: [...where].slice(0, MAX_PLACES),
        evidence: more ? [...evidence.slice(0, -1), { caption: "More of the same", text: `What was seen in ${more + 1} more places was left out. The places themselves are listed as affected.` }] : evidence,
      })),
      skipped: this.skipped,
      warnings: this.#warnings.slice(0, 20),
    };
  }
}
