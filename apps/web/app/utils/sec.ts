import {
  ENGAGEMENT_STATUS_META,
  ENGAGEMENT_TYPE_META,
  FINDING_STATE_META,
  REMEDIATION_META,
  SEVERITY_META,
  type Severity,
} from "@flawtrail/core";
import { daysFrom } from "./format";
import { $t } from "./text";

// Display helpers for the security vocabulary (labels, tones, colour classes).
// Colour roles (see packages/design/src/styles/tokens.css): SEV_BG for marks,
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

// What each is called in the language of the page. The labels in packages/core say the
// same in English, for the server and for agents (terms.test.ts compares them).
const isOne = <T extends string>(all: Record<T, unknown>, one: string): one is T => Object.hasOwn(all, one);
export const sevLabel = (s: string) => (isOne(SEVERITY_META, s) ? $t(`terms.severity.${s}`) : s);
/** Where there is no room for the word: "C". */
export const sevShort = (s: string) => (isOne(SEVERITY_META, s) ? $t(`terms.severityShort.${s}`) : s.slice(0, 1).toUpperCase());
export const stateMeta = (s: string) =>
  isOne(FINDING_STATE_META, s) ? { ...FINDING_STATE_META[s], label: $t(`terms.findingState.${s}.label`), description: $t(`terms.findingState.${s}.about`) } : { label: s, description: "", tone: "neutral" as const };
export const remediationMeta = (s: string) =>
  isOne(REMEDIATION_META, s) ? { ...REMEDIATION_META[s], label: $t(`terms.remediation.${s}.label`), description: $t(`terms.remediation.${s}.about`) } : { label: s, description: "", tone: "neutral" as const, closed: false };
export const engagementStatusMeta = (s: string) =>
  isOne(ENGAGEMENT_STATUS_META, s) ? { ...ENGAGEMENT_STATUS_META[s], label: $t(`terms.engagementStatus.${s}.label`), description: $t(`terms.engagementStatus.${s}.about`) } : { label: s, description: "", tone: "neutral" as const };
export const engagementTypeMeta = (t: string) =>
  isOne(ENGAGEMENT_TYPE_META, t) ? { ...ENGAGEMENT_TYPE_META[t], label: $t(`terms.engagementType.${t}`) } : { label: t, icon: "shield", codePrefix: "PT" };

/** "Due in 3 days", "Due today", "5 days overdue". */
export function dueText(dueAt: string | null | undefined): { text: string; overdue: boolean; soon: boolean } | null {
  if (!dueAt) return null;
  const d = daysFrom(dueAt);
  if (d < 0) return { text: $t("terms.due.overdue", { count: -d }), overdue: true, soon: false };
  if (d === 0) return { text: $t("terms.due.today"), overdue: false, soon: true };
  return { text: $t("terms.due.in", { count: d }), overdue: false, soon: d <= 7 };
}
