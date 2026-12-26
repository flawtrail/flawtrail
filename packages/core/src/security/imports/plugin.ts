import { markdownToDoc } from "../../markdown";
import { fingerprint } from "../finding";
import type { Severity } from "../severity";
import { cweOf, finish, Group, normaliseCvss } from "./util";
import type { ImportConfidence, ImportedIssue } from "./types";

/** An issue a plugin proposes. Its texts are Markdown. */
export interface ProposedIssue {
  rule: string;
  title: string;
  severity: Severity;
  cvss?: string;
  cwe?: string | number;
  affected: string[];
  description?: string;
  impact?: string;
  recommendation?: string;
  references: string[];
  evidence: { caption: string; text?: string; request?: string; response?: string }[];
  /** What else sets it apart, usually the host. */
  group?: string;
  confidence?: ImportConfidence;
}

/** What marks a finding from this issue, so other things in the same import can point at it. */
export const issueFingerprint = (pluginId: string, rule: string, group = "") => fingerprint([`plugin:${pluginId}`, rule, group]);

const doc = (markdown: string | undefined) => (markdown?.trim() ? markdownToDoc(markdown) : null);

/** What a plugin proposes, put through the same grouping and limits as the built-in scanners. */
export function issuesToImport(pluginId: string, issues: ProposedIssue[], from: { skipped?: number; warnings?: string[] } = {}): { tool: string; issues: ImportedIssue[]; skipped: number; warnings: string[] } {
  const groups = new Map<string, Group>();
  for (const i of issues) {
    const key = JSON.stringify([i.rule, i.group ?? ""]);
    const known = groups.get(key);
    const g = known ?? new Group(i.rule, i.group ?? "");
    if (!known) {
      groups.set(key, g);
      g.title = i.title;
      g.cvssVector = normaliseCvss(i.cvss);
      g.cwe = cweOf(i.cwe);
      g.description = doc(i.description);
      g.impact = doc(i.impact);
      g.recommendation = doc(i.recommendation);
    }
    g.rate(i.severity, i.confidence);
    i.affected.forEach((a) => g.addAffected(a));
    g.references.push(...i.references);
    for (const e of i.evidence) {
      if (e.request || e.response) g.addEvidence({ kind: "http", caption: e.caption, request: e.request, response: e.response });
      if (e.text) g.addEvidence({ kind: "text", caption: e.caption, body: e.text });
    }
  }
  // The prefix keeps a plugin called "zap" from matching what the built-in one found.
  const r = finish(`plugin:${pluginId}`, groups.values(), {}, from.skipped ?? 0, [...(from.warnings ?? [])]);
  return { ...r, tool: pluginId, issues: r.issues.map((i) => ({ ...i, tool: pluginId })) };
}
