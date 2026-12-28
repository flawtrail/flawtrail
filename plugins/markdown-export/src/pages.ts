import type { EngagementDetail } from "@flawtrail/plugin-kit";
import type { Finding, Gathered } from "./gather.ts";
import { block, code, demote, frontMatter, heading, join, paragraphs, plain, table } from "./markdown.ts";

/** Where a finding and its files go, without the ending: PT-26-014-F07. */
export type Names = Map<Finding, string>;

// ── The engagement ──

const LABELS = new Map([
  ["active", "Testing"], ["api", "API"], ["cloud", "Cloud configuration"], ["code_review", "Source code review"], ["external_network", "External infrastructure"], ["info", "Informational"],
  ["ip_range", "IP range"], ["ot", "Industrial control systems"], ["reviewer", "QA reviewer"], ["url", "URL"], ["web_app", "Web application"],
]);
/** The word Flawtrail itself shows for a value such as ip_range. */
const label = (value: string) => LABELS.get(value) ?? plain(value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " "));
const day = (iso: string | null) => iso?.slice(0, 10) ?? "";

/** The engagement and its findings. `names` links every finding to its file. */
export function overview({ engagement: e, findings }: Gathered, names?: Names): string {
  const dates = [day(e.startDate), day(e.endDate)].filter(Boolean).join(" to ");
  const facts = [["Customer", e.customer ? plain(e.customer) : ""], ["Type", label(e.type)], ["Status", label(e.status)], ["Dates", dates], ["Delivered", day(e.deliveredAt)], ["Systems", e.systems.map((s) => plain(`${s.name} (${s.key})`)).join(", ")], ["Exported", day(new Date().toISOString())]];
  const counts = ["critical", "high", "medium", "low", "info"].map((s) => [label(s), String(findings.filter((f) => f.severity === s).length)]);
  const without = findings.filter((f) => !f.evidence).length;
  const people = e.team.filter((m) => m.role !== "agent");
  const ref = (f: Finding) => (names ? `[${plain(f.ref ?? "Finding")}](findings/${names.get(f)}.md)` : plain(f.ref ?? "Finding"));
  return join(
    heading(1, `${e.code}: ${e.title}`),
    "> **This is a copy outside Flawtrail.** Flawtrail no longer decides who can read it, and later changes don't reach it. Keep it where only the right people can open it, and delete it when it's no longer needed.",
    facts.filter(([, v]) => v).map(([k, v]) => `- **${k}:** ${v}`).join("\n"),
    e.summary.trim() && join(heading(2, "Summary"), paragraphs(e.summary)).trim(),
    scope(e),
    people.length > 0 && join(heading(2, "Team"), people.map((m) => `- ${plain(m.name)}, ${label(m.role)}`).join("\n")).trim(),
    heading(2, "Findings"),
    findings.length ? table(counts.map(([s]) => s!), [counts.map(([, n]) => n!)]) : "There are no released findings.",
    findings.length > 0 && table(["Number", "Title", "Severity", "CVSS", "Status"], findings.map((f) => [ref(f), plain(f.title), label(f.severity), f.cvss ? String(f.cvss.score) : "", label(f.status ?? "")])),
    "Only released findings are here, and only those that the person who exported them may see.",
    without > 0 && (without === findings.length ? "Evidence isn't included." : `The export would be too large with all evidence, so the ${without} least severe findings are without.`),
  );
}

function scope({ scope: items }: EngagementDetail): string {
  const list = (title: string, inScope: boolean) => {
    const rows = items.filter((s) => s.inScope === inScope).map((s) => [label(s.kind), code(s.value).replace(/\|/g, "\\|"), plain(s.notes)]);
    return rows.length > 0 && join(heading(2, title), table(["Kind", "Target", "Notes"], rows)).trim();
  };
  return join(list("Scope", true), list("Out of scope", false)).trim();
}

export const report = (r: NonNullable<Gathered["report"]>) =>
  join(
    heading(1, r.title || "Report"),
    r.subtitle && plain(r.subtitle),
    "> The text of the delivered report. Tables, charts and pictures that Flawtrail draws in the PDF aren't here; the findings have files of their own.",
    ...r.sections.flatMap((s) => [
      // The title already is Markdown.
      s.title && `## ${s.title}`,
      demote(s.markdown, 3),
    ]),
  );

// ── A finding ──

export function properties(f: Finding): string {
  const date = (iso: string | null) => (iso ? new Date(iso) : null);
  return frontMatter({
    ref: f.ref, title: f.title, severity: f.severity, cvss: f.cvss?.score ?? null, cvss_vector: f.cvss?.vector ?? null, cwe: f.cwe, owasp: f.owasp, status: f.status,
    engagement: f.engagement.code, system: f.system?.name ?? null, affected: f.affected, tags: f.tags, ticket: f.ticket, released: date(f.releasedAt), due: date(f.dueAt), updated: date(f.updatedAt), url: f.url,
  });
}

/** The write-up, with its title at `level`. `folder` is where its pictures are; without one they are only mentioned. */
export function writeUp(f: Finding, level: number, folder?: { path: string; name: string }): string {
  const section = (title: string, text: string | false) => text && join(heading(level + 1, title), text).trim();
  const text = (title: string, markdown: string) => section(title, markdown.trim() && demote(markdown.trim(), level + 2));
  const empty = ![f.description, f.impact, f.steps, f.recommendation].some((t) => t.trim());
  return join(
    heading(level, [f.ref, f.title].filter(Boolean).join(": ")),
    [`**Severity:** ${label(f.severity)}`, f.cvss && `**CVSS:** ${f.cvss.score} (${code(f.cvss.vector)})`, f.status && `**Status:** ${label(f.status)}`].filter(Boolean).join(" · "),
    section("Affected", f.affected.map((a) => `- ${code(a)}`).join("\n")),
    empty && "The write-up is empty.",
    text("Description", f.description),
    text("Impact", f.impact),
    text("Steps to reproduce", f.steps),
    text("Recommendation", f.recommendation),
    f.status === "risk_accepted" && section("Accepted risk", join(f.riskUntil && `Accepted until ${day(f.riskUntil)}.`, paragraphs(f.riskReason)).trim()),
    section("References", f.references.map((r) => `- ${/^https?:\/\/\S+$/i.test(r) ? `<${r.replace(/[<>]/g, (c) => encodeURIComponent(c))}>` : plain(r)}`).join("\n")),
    !!f.evidence?.length && section("Evidence", f.evidence.map((e, i) => evidence(e, i + 1, level + 2, folder)).join("\n\n")),
  );
}

function evidence(e: NonNullable<Finding["evidence"]>[number], number: number, level: number, folder?: { path: string; name: string }): string {
  const caption = e.caption.trim() || `Evidence ${number}`;
  const file = e.fileName && folder && `${folder.path}${evidenceName(folder.name, e.fileName)}`;
  return join(
    heading(level, caption),
    e.request && `Request:\n\n${block(e.request, "http")}`,
    e.response && `Response:\n\n${block(e.response, "http")}`,
    e.text && (e.kind === "note" ? paragraphs(e.text) : block(e.text)),
    file ? `${e.kind === "image" ? "!" : ""}[${plain(caption)}](${file})` : (e.kind === "image" || e.kind === "file") && `This ${e.kind === "image" ? "picture" : "file"} is only in Flawtrail${e.fileName ? " and in the ZIP" : ""}.`,
  ).trim();
}

export const evidenceName = (finding: string, fileName: string) => `${finding}-${fileName.replace(/[^\w.-]+/g, "-")}`;
