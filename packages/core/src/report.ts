import { z } from "zod";
import { cmp, doc, h, p } from "./build";
import { walk, type DocNode } from "./document";
import { displayFieldValue, type FieldDefinitionInput, type FieldType, type FindingField } from "./fields";
import { reportText } from "./labels";
import type { CvssVersion } from "./security/cvss";
import type { EvidenceKind, RemediationStatus } from "./security/finding";
import type { ScopeKind } from "./security/engagement";
import type { Severity } from "./security/severity";

// A pentest report is assembled from the engagement's data, not typed into a
// word processor. The narrative sections (executive summary, scope notes,
// methodology …) are edited in the editor; everything else — the scope table,
// the findings overview, every finding in full, retest results — comes from
// the records and is rendered by report components reading ReportData from
// the render context. composeReport() lays the sections out as one document
// so pagination, contents, numbering, headers and the PDF work unchanged.

export interface ReportEvidence {
  id: string;
  kind: EvidenceKind;
  caption: string;
  assetId: string | null;
  /** http: raw request and response; text: tool output; note: plain text. */
  request: string;
  response: string;
  body: string;
}

export interface ReportRetest {
  result: "passed" | "failed";
  date: string;
  note: DocNode | null;
  tester: string;
}

/** Something the theme asks for on a finding, filled in. */
export interface ReportFindingField {
  key: string;
  label: string;
  type: FieldType;
  value: string | number | boolean;
  /** As it is printed, in the report's language. */
  text: string;
}

/** What plugins stored for reports to show: by the plugin's id, then by the key in its storage. */
export type ReportPluginValues = Record<string, Record<string, unknown>>;

export interface ReportFinding {
  id: string;
  ref: string;
  number: number;
  title: string;
  severity: Severity;
  cvss: { version: CvssVersion; vector: string; score: number } | null;
  cwe: string;
  owasp: string;
  system: string;
  affected: string[];
  description: DocNode | null;
  impact: DocNode | null;
  steps: DocNode | null;
  recommendation: DocNode | null;
  references: string[];
  fields?: ReportFindingField[];
  evidence: ReportEvidence[];
  /** Remediation status at the time of the report (null before release). */
  status: RemediationStatus | null;
  retest: ReportRetest | null;
  plugins?: ReportPluginValues;
}

/** How findings together lead somewhere worse than each of them alone. */
export interface ReportAttackPath {
  id: string;
  title: string;
  severity: Severity;
  /** What someone has at the end of it. */
  outcome: string;
  /** A step without a title of its own takes the finding's. */
  steps: { title: string; text: string; findingId: string | null }[];
}

export interface ReportScopeItem {
  kind: ScopeKind;
  value: string;
  notes: string;
  inScope: boolean;
  system: string;
}

/** Something that was run against a target, for the appendix. */
export interface ReportLogEntry {
  start: string;
  end: string | null;
  who: string;
  tool: string;
  target: string;
  source: string;
  outcome: string;
  command: string;
  tags: string[];
}

export interface ReportData {
  engagement: {
    code: string;
    title: string;
    type: string;
    startDate: string;
    endDate: string;
    vendor: string;
    lead: string;
    /** Who it is made for, when that is a customer. */
    customer: string;
  };
  /** The people, and after them the AI agents when the engagement shows them. Reports from before have no `agent`. */
  team: { name: string; role: string; organisation: string; agent?: boolean }[];
  systems: { key: string; name: string; criticality: string; owner: string }[];
  scope: ReportScopeItem[];
  findings: ReportFinding[];
  attackPaths: ReportAttackPath[];
  /** SLA days by severity, for the rating scale. */
  sla: Partial<Record<Severity, number | null>>;
  /** The activity log, only when a section shows it, and only what that shows. */
  activity?: { entries: ReportLogEntry[]; /** How many more there are. */ more: number };
  /** What plugins stored with the engagement. */
  plugins?: ReportPluginValues;
}

/** What of the values on a finding goes in the report: what the theme asks for, and nothing else the organisation keeps. */
export function reportFields(defs: FindingField[], values: unknown, lang: string): ReportFindingField[] {
  const v = (values ?? {}) as Record<string, unknown>;
  return defs.flatMap((d) => (d.asked ? (asPrinted(d, v[d.key], lang) ?? []) : []));
}

export function asPrinted(d: Pick<FieldDefinitionInput, "key" | "label" | "type">, value: unknown, lang: string): ReportFindingField | null {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return null;
  const text = displayFieldValue(d, value, lang);
  return text ? { key: d.key, label: d.label, type: d.type, value, text } : null;
}

export function emptyReportData(): ReportData {
  return {
    engagement: { code: "", title: "", type: "", startDate: "", endDate: "", vendor: "", lead: "", customer: "" },
    team: [],
    systems: [],
    scope: [],
    findings: [],
    attackPaths: [],
    sla: {},
  };
}

/** What a section of a report is, whatever it is called and in whichever language. More than one can be the same. */
export const SECTION_ROLES = ["executive-summary", "introduction", "scope", "method", "findings", "recommendations", "conclusion", "appendix"] as const;
export type SectionRole = (typeof SECTION_ROLES)[number];
/** "" for none of them. */
export const sectionRoleSchema = z.enum([...SECTION_ROLES, ""]);
/** A stored value as a role. */
export const sectionRole = (value: unknown): SectionRole | "" => sectionRoleSchema.catch("").parse(value);

export interface ReportSectionInput {
  id: string;
  title: string;
  content: DocNode | null;
  role?: SectionRole | "";
}

/** The block that expands into one heading plus one `finding` block per finding. */
export const FINDING_DETAILS = "finding-details";
/** The same for the attack paths. */
export const ATTACK_PATHS = "attack-paths";

const isComponent = (block: DocNode, name: string) => block.type === "componentBlock" && block.attrs?.name === name;

/** The appendix with the activity log. */
export const ACTIVITY_LOG = "activity-log";
/** Entries of the activity log in a report. */
export const REPORT_LOG_MAX = 1000;

/**
 * What the sections show of the activity log, or null when none of them does. A
 * report keeps no more of it than it prints: who reads it may read its data too.
 */
export function activityAsked(contents: (DocNode | null | undefined)[]): { commands: boolean; who: boolean; source: boolean; /** Not only entries with one of `tags`. */ all: boolean; tags: string[] } | null {
  const shown: Record<string, unknown>[] = [];
  for (const c of contents) walk(c, (n) => void (isComponent(n, ACTIVITY_LOG) && shown.push((n.attrs?.props ?? {}) as Record<string, unknown>)));
  if (!shown.length) return null;
  const tags = shown.map((s) => String(s.tag ?? "").trim());
  return { commands: shown.some((s) => s.showCommands === true), who: shown.some((s) => s.showWho !== false), source: shown.some((s) => s.showSource !== false), all: !tags.every(Boolean), tags: [...new Set(tags.filter(Boolean))] };
}

/** The section an executive summary belongs in: the one that is said to be it, or else the one with the overview by severity or a name like it. */
export function summarySection<T extends { title: string; content: DocNode | null; role?: string }>(sections: T[]): T | undefined {
  return (
    sections.find((s) => s.role === "executive-summary") ??
    sections.find((s) => s.content?.content?.some((b) => isComponent(b, "severity-summary"))) ??
    sections.find((s) => /summary|sammendrag|sammanfattning|resum|résum|zusammenfassung/i.test(s.title)) ??
    sections[0]
  );
}

/** Whether a section shows the attack paths. */
export const showsAttackPaths = (content: DocNode | null | undefined): boolean => !!content?.content?.some((b) => isComponent(b, ATTACK_PATHS));

/**
 * One document from the report sections: each section becomes a level-1
 * heading followed by its content; a `finding-details` block becomes a
 * level-2 heading and a `finding` component per finding, so every finding is
 * in the table of contents and numbered like any other heading. The attack
 * paths work the same way, and a section with nothing but them stays out of
 * the report while there are none. What a section is goes along on its heading,
 * and on others as large in its text: a theme takes those for sections too.
 */
export function composeReport(sections: ReportSectionInput[], data: ReportData): DocNode {
  const blocks: DocNode[] = [];
  for (const s of sections) {
    const role = sectionRole(s.role);
    const as = (b: DocNode): DocNode => (role && b.type === "heading" && b.attrs?.level === 1 ? { ...b, attrs: { ...b.attrs, role } } : b);
    const written = (s.content?.content ?? []).filter((b) => !(b.type === "paragraph" && !b.content?.length));
    const body = written.flatMap((b) => {
      if (isComponent(b, FINDING_DETAILS)) return expandFindings(data, (b.attrs?.props ?? {}) as Record<string, unknown>);
      if (isComponent(b, ATTACK_PATHS)) return data.attackPaths.flatMap((a) => [h(2, a.title), cmp("attack-path", { id: a.id })]);
      return [b];
    });
    if (written.length && !body.length) continue;
    blocks.push(...[h(1, s.title || "Untitled section"), ...body].map(as));
  }
  return doc(...(blocks.length ? blocks : [p()]));
}

function expandFindings(data: ReportData, props: Record<string, unknown>): DocNode[] {
  const minRank = typeof props.minSeverity === "string" ? props.minSeverity : "info";
  const order: Severity[] = ["critical", "high", "medium", "low", "info"];
  const limit = order.indexOf(minRank as Severity);
  const list = data.findings.filter((f) => order.indexOf(f.severity) <= (limit < 0 ? 4 : limit));
  if (!list.length) return [cmp("findings-table", {})];
  return list.flatMap((f) => [h(2, `${f.ref} ${f.title}`), cmp("finding", { id: f.id })]);
}

/** Sections a new engagement's report starts with, in its language. What somebody has to write is a TODO, so it can't be overlooked. */
export function defaultReportSections(lang?: string): { title: string; role: SectionRole | ""; content: DocNode }[] {
  const says = (key: Parameters<typeof reportText>[1]) => reportText(lang, key);
  return [
    {
      title: says("sections.summary"),
      role: "executive-summary",
      content: doc(
        p(says("sections.summaryGuide")),
        cmp("severity-summary", {}),
      ),
    },
    {
      title: says("sections.scope"),
      role: "scope",
      content: doc(
        p(says("sections.scopeGuide")),
        cmp("scope-table", {}),
      ),
    },
    { title: says("sections.overview"), role: "", content: doc(cmp("findings-table", {})) },
    { title: says("sections.findings"), role: "findings", content: doc(cmp(FINDING_DETAILS, {})) },
    {
      title: says("sections.ratings"),
      role: "appendix",
      content: doc(
        p(says("sections.ratingsText")),
        cmp("severity-scale", {}),
      ),
    },
  ];
}
