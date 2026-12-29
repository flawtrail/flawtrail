import { localeOf } from "@flawtrail/i18n";
import { SEVERITIES, cvssShift, rank, slugify, type DocLabelKey, type DocNode, type ReportFinding, type Severity } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { MAX_FINDING_DEPTH } from "../custom/limits";

// Shared bits of the report components: labels in the report language,
// score formatting, ordering and cross-references.

const STATUS_LABEL: Record<string, DocLabelKey> = {
  open: "open",
  in_progress: "inProgress",
  ready_for_retest: "readyForRetest",
  resolved: "resolved",
  risk_accepted: "riskAccepted",
  false_positive: "falsePositive",
};

const SCOPE_LABEL: Record<string, DocLabelKey> = {
  url: "scopeUrl",
  domain: "scopeDomain",
  host: "scopeHost",
  ip_range: "scopeIpRange",
  api: "scopeApi",
  mobile_app: "scopeMobileApp",
  repository: "scopeRepository",
  cloud_account: "scopeCloudAccount",
  other: "scopeOther",
};

const MEANING_LABEL: Record<Severity, DocLabelKey> = {
  critical: "meaningCritical",
  high: "meaningHigh",
  medium: "meaningMedium",
  low: "meaningLow",
  info: "meaningInfo",
};

/** The CVSS base score range each rating covers. */
export const CVSS_RANGES: Record<Severity, [number, number]> = {
  critical: [9, 10],
  high: [7, 8.9],
  medium: [4, 6.9],
  low: [0.1, 3.9],
  info: [0, 0],
};

export function severityLabel(ctx: RenderContext, s: string): string {
  return (SEVERITIES as readonly string[]).includes(s) ? ctx.t(s as Severity) : s;
}

export function statusLabel(ctx: RenderContext, s: string | null | undefined): string {
  if (!s) return "";
  const key = STATUS_LABEL[s];
  return key ? ctx.t(key) : s;
}

export function scopeKindLabel(ctx: RenderContext, kind: string): string {
  const key = SCOPE_LABEL[kind];
  return key ? ctx.t(key) : kind;
}

export function severityMeaning(ctx: RenderContext, s: Severity): string {
  return ctx.t(MEANING_LABEL[s]);
}

/** CVSS scores always carry one decimal: 9.8, 6,5 (nb). */
export function fmtScore(score: number | null | undefined, lang: string): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return "";
  return new Intl.NumberFormat(localeOf(lang), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(score);
}

/** Why a finding's severity and its CVSS score don't say the same, or nothing where they do. */
export function ratingNote(ctx: RenderContext, f: ReportFinding): string {
  const shift = cvssShift(f.severity, f.cvss?.score);
  return shift ? `${ctx.t(shift.raised ? "ratedHigher" : "ratedLower")} ${severityLabel(ctx, shift.from)}.` : "";
}

/** Most severe first, then by finding number. */
export function orderFindings(list: ReportFinding[]): ReportFinding[] {
  return [...list].sort((a, b) => rank(b.severity) - rank(a.severity) || a.number - b.number);
}

export function atLeast(list: ReportFinding[], min: string): ReportFinding[] {
  const floor = rank(min);
  return floor < 0 ? list : list.filter((f) => rank(f.severity) >= floor);
}

/** Id of the heading composeReport() gives a finding ("F-01 Title"), for links from tables. */
export function findingAnchor(f: Pick<ReportFinding, "ref" | "title">): string {
  return `h-${slugify(`${f.ref} ${f.title}`)}`;
}

/** Whether a narrative says anything (an empty editor still stores a paragraph). */
export function hasContent(d: DocNode | null | undefined): d is DocNode {
  return !!d?.content?.some((n) => n.type !== "paragraph" || n.content?.length);
}

/** Only web links become links; anything else prints as text. */
export function safeUrl(s: string): string | undefined {
  return /^https?:\/\//i.test(s.trim()) ? s.trim() : undefined;
}

/** Whether a finding in the texts of these findings can't be written out: a text can have one in it, but not without end. */
export const endlessFinding = (id: string, around: readonly string[]) => around.includes(id) || around.length >= MAX_FINDING_DEPTH;
