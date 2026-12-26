import {
  ENGAGEMENT_STATUS_META,
  ENGAGEMENT_TYPE_META,
  FINDING_STATE_META,
  REMEDIATION_META,
  SEVERITY_META,
  type EngagementStatus,
  type EngagementType,
  type FindingState,
  type RemediationStatus,
  type Severity,
} from "@flawtrail/core";

// Display helpers for the security vocabulary (labels, tones, colour classes).
// Colour roles (see packages/ui/src/styles/index.css): SEV_BG for marks,
// SEV_TEXT for coloured text on the page, SEV_SOFT for tinted badges,
// SEV_SOLID for filled badges. Tailwind needs the class names spelled out.

/** Who put something in the inbox. */
export const REPORTER_ICONS = { manual: "user-round", agent: "bot", plugin: "blocks" } as const;

export const SEV_TEXT: Record<Severity, string> = {
  critical: "text-sev-critical-ink",
  high: "text-sev-high-ink",
  medium: "text-sev-medium-ink",
  low: "text-sev-low-ink",
  info: "text-sev-info-ink",
};
export const SEV_BG: Record<Severity, string> = {
  critical: "bg-sev-critical",
  high: "bg-sev-high",
  medium: "bg-sev-medium",
  low: "bg-sev-low",
  info: "bg-sev-info",
};
export const SEV_SOFT: Record<Severity, string> = {
  critical: "bg-sev-critical-soft text-sev-critical-ink",
  high: "bg-sev-high-soft text-sev-high-ink",
  medium: "bg-sev-medium-soft text-sev-medium-ink",
  low: "bg-sev-low-soft text-sev-low-ink",
  info: "bg-sev-info-soft text-sev-info-ink",
};

export const SEV_SOLID: Record<Severity, string> = {
  critical: "bg-sev-critical-solid text-sev-critical-on",
  high: "bg-sev-high-solid text-sev-high-on",
  medium: "bg-sev-medium-solid text-sev-medium-on",
  low: "bg-sev-low-solid text-sev-low-on",
  info: "bg-sev-info-solid text-sev-info-on",
};

export const sevLabel = (s: string) => SEVERITY_META[s as Severity]?.label ?? s;
export const stateMeta = (s: string) => FINDING_STATE_META[s as FindingState] ?? { label: s, description: "", tone: "neutral" as const };
export const remediationMeta = (s: string) => REMEDIATION_META[s as RemediationStatus] ?? { label: s, description: "", tone: "neutral" as const, closed: false };
export const engagementStatusMeta = (s: string) => ENGAGEMENT_STATUS_META[s as EngagementStatus] ?? { label: s, description: "", tone: "neutral" as const };
export const engagementTypeMeta = (t: string) => ENGAGEMENT_TYPE_META[t as EngagementType] ?? { label: t, icon: "shield", codePrefix: "PT" };

/** "Due in 3 days", "Due today", "5 days overdue". */
export function dueText(dueAt: string | null | undefined): { text: string; overdue: boolean; soon: boolean } | null {
  if (!dueAt) return null;
  const d = daysFrom(dueAt);
  if (d < 0) return { text: `${-d} ${-d === 1 ? "day" : "days"} overdue`, overdue: true, soon: false };
  if (d === 0) return { text: "Due today", overdue: false, soon: true };
  return { text: `Due in ${d} ${d === 1 ? "day" : "days"}`, overdue: false, soon: d <= 7 };
}
