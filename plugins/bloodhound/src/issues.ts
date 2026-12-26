import { escapeMarkdown, type PluginAttackPath, type PluginIssue } from "@flawtrail/plugin-kit";
import { type Rule, TEXTS } from "./texts.ts";
import { compare, oneLine, table } from "./text.ts";

// One finding for each weakness in each domain, with everything it is about.
//
// The domain is always in `group`, also when there is only one. What counts as
// the same finding must not depend on what else was in the file: one domain
// today and the whole forest tomorrow would otherwise give everything twice.

export type Severity = PluginIssue["severity"];
const RANK: Record<Severity, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };
const worst = (a: Severity, b: Severity) => (RANK[a] >= RANK[b] ? a : b);

/** The most Flawtrail takes from a plugin. It keeps the first 500 itself, so the ones that matter come first. */
const MAX_AFFECTED = 5000;
const MAX_WARNINGS = 20;

/** What a check found: some things with the same weakness. */
export interface Found<T> {
  rule: Rule;
  items: T[];
  domain(item: T): string;
  /** What to fix, as it should be listed: an account, a machine, or "A → B". */
  affected(item: T): string;
  /** What is known about each, as a table under the evidence. */
  columns: string[];
  row(item: T): string[];
  severity: Severity | ((items: T[]) => Severity);
  /** Over the evidence. */
  caption: string;
  /** The ones to look at first: privileged accounts, domain controllers. */
  first?(item: T): boolean;
  /** One more paragraph, when these ask for it. Markdown. */
  note?(items: T[]): string;
  /** Leave out for certain. */
  confidence?: "firm" | "tentative";
}

interface Issue {
  rule: Rule;
  domain: string;
  severity: Severity;
  affected: Set<string>;
  evidence: { caption: string; text: string }[];
  notes: Set<string>;
  confidence?: "firm" | "tentative";
}

export class Issues {
  readonly #issues = new Map<string, Issue>();
  readonly #warnings = new Set<string>();
  readonly #paths: PluginAttackPath[] = [];
  readonly #includeInformational: boolean;
  /** Informational findings that nobody asked for. */
  readonly #quiet = new Set<string>();
  skipped = 0;

  constructor(includeInformational: boolean) {
    this.#includeInformational = includeInformational;
  }

  add<T>(found: Found<T>) {
    const byDomain = new Map<string, { item: T; affected: string; first: boolean }[]>();
    for (const item of found.items) {
      const entry = { item, affected: oneLine(found.affected(item), 500), first: found.first?.(item) ?? false };
      const domain = found.domain(item);
      const list = byDomain.get(domain);
      if (list) list.push(entry);
      else byDomain.set(domain, [entry]);
    }
    for (const [domain, entries] of byDomain) {
      entries.sort((a, b) => Number(b.first) - Number(a.first) || compare(a.affected, b.affected));
      const items = entries.map((e) => e.item);
      const severity = typeof found.severity === "string" ? found.severity : found.severity(items);
      if (severity === "info" && !this.#includeInformational) {
        this.skipped++;
        this.#quiet.add(TEXTS[found.rule].title);
        continue;
      }
      const key = JSON.stringify([found.rule, domain]);
      let issue = this.#issues.get(key);
      if (!issue) this.#issues.set(key, (issue = { rule: found.rule, domain, severity, affected: new Set(), evidence: [], notes: new Set(), confidence: found.confidence }));
      issue.severity = worst(issue.severity, severity);
      if (!found.confidence) issue.confidence = undefined;
      for (const e of entries) issue.affected.add(e.affected);
      issue.evidence.push({ caption: oneLine(`${found.caption} (${items.length})`), text: table(found.columns, items.map((i) => found.row(i))) });
      const note = found.note?.(items);
      if (note) issue.notes.add(note);
    }
  }

  has(rule: Rule, domain: string): boolean {
    return this.#issues.has(JSON.stringify([rule, domain]));
  }
  propose(path: PluginAttackPath) {
    this.#paths.push(path);
  }
  warn(text: string) {
    this.#warnings.add(oneLine(text));
  }

  result() {
    const all = [...this.#issues.values()].sort((a, b) => RANK[b.severity] - RANK[a.severity] || compare(a.rule, b.rule) || compare(a.domain, b.domain));
    const several = new Set(all.map((i) => i.domain)).size > 1;
    if (this.#quiet.size) this.warn(`Left out, because they only inform: ${[...this.#quiet].sort(compare).join("; ")}. Include informational issues to import them.`);
    const warnings = [...this.#warnings];
    return {
      issues: all.map(({ rule, domain, severity, affected, evidence, notes, confidence }) => {
        const { title, description, impact, recommendation, references, cwe } = TEXTS[rule];
        const name = domain || "the domain";
        return {
          rule,
          group: domain || undefined,
          title: several && domain ? oneLine(`${title} (${domain})`) : title,
          severity,
          confidence,
          cwe,
          description: [description.replaceAll("{domain}", () => escapeMarkdown(name)), ...notes].join("\n\n"),
          impact,
          recommendation,
          references: [...references],
          affected: [...affected].slice(0, MAX_AFFECTED),
          evidence: evidence.slice(0, 10),
        };
      }),
      attackPaths: this.#paths,
      skipped: this.skipped,
      warnings: warnings.length > MAX_WARNINGS ? [...warnings.slice(0, MAX_WARNINGS - 1), `${warnings.length - MAX_WARNINGS + 1} more warnings were left out.`] : warnings,
    };
  }
}
