import type { FindingDetail } from "@flawtrail/plugin-kit";
import { bullets, fromMarkdown, heading, link, paragraph, text, type Node } from "../../jira/src/markdown.ts";
import { line } from "./text.ts";

// What a ticket about a finding says, before it is written the way one system
// wants it. Only what everybody who can open the finding can read: no evidence,
// no discussions, no names, and not why a risk was accepted.

export const SEVERITY = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Info" };
const MOST_TARGETS = 20;

export const titleOf = (f: FindingDetail) => `[${SEVERITY[f.severity]}] ${f.ref ?? ""}: ${f.title}`;

export function contentOf(f: FindingDetail, full: boolean): Node[] {
  return [...facts(f), ...(full ? writeUp(f) : [paragraph(text("The full write-up is in Flawtrail."))])];
}

function facts(f: FindingDetail): Node[] {
  const row = (label: string, value: string | false | null | undefined) => (value ? [[paragraph(text(`${label}: `, { type: "strong" }), text(value))]] : []);
  const more = f.affected.length - MOST_TARGETS;
  const targets = [...f.affected.slice(0, MOST_TARGETS).map((a) => line(a, 500) || "-"), ...(more > 0 ? [`And ${more} more in Flawtrail.`] : [])];
  return [
    paragraph(text(`Open ${f.ref ?? "the finding"} in Flawtrail`, link(f.url))),
    bullets([
      ...row("Severity", SEVERITY[f.severity]),
      ...row("CVSS", f.cvss && `${f.cvss.score} (${f.cvss.vector})`),
      ...row("System", f.system && line(f.system.name, 200)),
      ...row("Fix before", f.dueAt?.slice(0, 10)),
    ]),
    ...(targets.length ? [heading(3, text("Affected")), bullets(targets.map((t) => [paragraph(text(t))]))] : []),
  ];
}

function writeUp(f: FindingDetail): Node[] {
  const part = (title: string, content: Node[]) => (content.length ? [heading(2, text(title)), ...content] : []);
  const references = f.references.filter((r) => /^https?:\/\//i.test(r));
  return [
    ...part("Description", fromMarkdown(f.description)),
    ...part("Impact", fromMarkdown(f.impact)),
    ...part("Steps to reproduce", fromMarkdown(f.steps)),
    ...part("Recommendation", fromMarkdown(f.recommendation)),
    ...part("References", references.length ? [bullets(references.map((r) => [paragraph(text(r, link(r)))]))] : []),
  ];
}

const linkTo = (f: FindingDetail) => text(`${f.ref ?? "The finding"} in Flawtrail`, link(f.url));
/** A comment about what happened in Flawtrail. */
export const newsOf = (message: string, f: FindingDetail): Node[] => [paragraph(text(`${message} `), linkTo(f))];
/** A comment in somebody's own words. */
export const wordsOf = (markdown: string, f: FindingDetail): Node[] => [...fromMarkdown(markdown), paragraph(linkTo(f))];

export const REST = "The rest didn't fit. It is in Flawtrail.";
