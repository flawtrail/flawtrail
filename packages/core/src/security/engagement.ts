import type { Tone } from "./finding";

// Engagements: one planned piece of testing against one or more systems,
// with a team, a scope, findings and a report.

export const ENGAGEMENT_TYPES = [
  "web_app", "api", "mobile_app", "external_network", "internal_network", "cloud", "ot", "code_review", "red_team", "bug_bounty", "retest",
] as const;
export type EngagementType = (typeof ENGAGEMENT_TYPES)[number];

export const ENGAGEMENT_TYPE_META: Record<EngagementType, { label: string; icon: string; codePrefix: string }> = {
  web_app: { label: "Web application", icon: "app-window", codePrefix: "PT" },
  api: { label: "API", icon: "braces", codePrefix: "PT" },
  mobile_app: { label: "Mobile app", icon: "smartphone", codePrefix: "PT" },
  external_network: { label: "External infrastructure", icon: "globe", codePrefix: "PT" },
  internal_network: { label: "Internal network", icon: "network", codePrefix: "PT" },
  cloud: { label: "Cloud configuration", icon: "cloud", codePrefix: "PT" },
  ot: { label: "Industrial control systems", icon: "factory", codePrefix: "PT" },
  code_review: { label: "Source code review", icon: "file-code-2", codePrefix: "CR" },
  red_team: { label: "Red team", icon: "crosshair", codePrefix: "RT" },
  bug_bounty: { label: "Bug bounty", icon: "target", codePrefix: "BB" },
  retest: { label: "Retest", icon: "rotate-ccw", codePrefix: "RE" },
};
/** What stands under the title of a report until somebody writes something else. */
export function reportSubtitle(type: string): string {
  const meta = ENGAGEMENT_TYPE_META[type as EngagementType];
  return meta?.codePrefix === "PT" ? `${meta.label} penetration test` : (meta?.label ?? type);
}

export const ENGAGEMENT_STATUSES = ["planned", "active", "reporting", "delivered", "closed", "cancelled"] as const;
export type EngagementStatus = (typeof ENGAGEMENT_STATUSES)[number];
/** What people work on now comes first in a list. */
export const ENGAGEMENT_LIST_ORDER = ["active", "reporting", "planned", "delivered", "closed", "cancelled"] as const satisfies readonly EngagementStatus[];
/** Where new work still goes. */
export const OPEN_ENGAGEMENTS: EngagementStatus[] = ["planned", "active", "reporting"];

export const ENGAGEMENT_STATUS_META: Record<EngagementStatus, { label: string; description: string; tone: Tone }> = {
  planned: { label: "Planned", description: "Scoped and scheduled. Testing hasn't started.", tone: "neutral" },
  active: { label: "Testing", description: "Testing is under way. Agents may submit findings.", tone: "accent" },
  reporting: { label: "Reporting", description: "Testing is done. Findings are in QA and the report is being written.", tone: "info" },
  delivered: { label: "Delivered", description: "The report went out and the findings were released to the owners.", tone: "success" },
  closed: { label: "Closed", description: "Every finding is resolved, accepted or retested.", tone: "muted" },
  cancelled: { label: "Cancelled", description: "Didn't go ahead.", tone: "muted" },
};

export const MEMBER_ROLES = ["lead", "tester", "reviewer", "agent", "observer"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const MEMBER_ROLE_META: Record<MemberRole, { label: string; description: string }> = {
  lead: { label: "Lead", description: "Runs the engagement, writes the summary, delivers the report." },
  tester: { label: "Tester", description: "Tests and writes findings." },
  reviewer: { label: "QA reviewer", description: "Approves findings before they go in the report." },
  agent: { label: "Agent", description: "An AI agent. Its findings arrive in triage." },
  observer: { label: "Observer", description: "Reads along." },
};

/** Member roles that may write findings and notes. */
export const WRITING_ROLES: MemberRole[] = ["lead", "tester"];

export const SCOPE_KINDS = ["url", "domain", "host", "ip_range", "api", "mobile_app", "repository", "cloud_account", "other"] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

export const SCOPE_KIND_META: Record<ScopeKind, { label: string; icon: string; placeholder: string }> = {
  url: { label: "URL", icon: "link", placeholder: "https://portal.example.com" },
  domain: { label: "Domain", icon: "globe", placeholder: "*.example.com" },
  host: { label: "Host", icon: "server", placeholder: "app01.example.net" },
  ip_range: { label: "IP range", icon: "network", placeholder: "10.20.0.0/24" },
  api: { label: "API", icon: "braces", placeholder: "https://api.example.com/v2 (OpenAPI attached)" },
  mobile_app: { label: "Mobile app", icon: "smartphone", placeholder: "no.example.app (Android 4.2.0)" },
  repository: { label: "Repository", icon: "git-branch", placeholder: "git.example.com/payments/api @ main" },
  cloud_account: { label: "Cloud account", icon: "cloud", placeholder: "Azure subscription prod-payments" },
  other: { label: "Other", icon: "box", placeholder: "Describe the target" },
};

/** Journal entries: what was tested when, written by people and agents. */
export const NOTE_KINDS = ["note", "agent_log", "import"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

/** Next engagement code for a prefix and year: PT-26-014. */
export function engagementCode(prefix: string, year: number, sequence: number): string {
  return `${prefix}-${String(year % 100).padStart(2, "0")}-${String(sequence).padStart(3, "0")}`;
}
