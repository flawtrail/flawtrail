import type { Severity } from "./severity";

// A finding has two lives. While the team writes it, it moves through QA
// (state). Once released to the system's owners it is something to fix
// (status). The two never mix: owners never see a finding that is not
// released, and remediation only starts at release.

// ---------------------------------------------------------------------------
// Authoring (QA)

export const FINDING_STATES = ["triage", "draft", "in_review", "changes_requested", "ready", "dismissed"] as const;
export type FindingState = (typeof FINDING_STATES)[number];

export const FINDING_STATE_META: Record<FindingState, { label: string; description: string; tone: Tone }> = {
  triage: { label: "Triage", description: "Submitted by an agent or a scanner import. Someone has to accept or dismiss it.", tone: "accent" },
  draft: { label: "Draft", description: "Being written.", tone: "neutral" },
  in_review: { label: "In review", description: "Waiting for QA.", tone: "info" },
  changes_requested: { label: "Changes requested", description: "QA sent it back.", tone: "warning" },
  ready: { label: "Ready", description: "Passed QA. Goes into the report.", tone: "success" },
  dismissed: { label: "Dismissed", description: "Not a finding. Kept so that imports don't add it again.", tone: "muted" },
};

export type Tone = "neutral" | "info" | "warning" | "success" | "danger" | "accent" | "muted";

/** Which QA moves are possible from a state, and who may make them. */
export const STATE_TRANSITIONS: Record<FindingState, { to: FindingState; label: string; needs: "write" | "review" }[]> = {
  triage: [
    { to: "draft", label: "Accept", needs: "write" },
    { to: "dismissed", label: "Dismiss", needs: "write" },
  ],
  draft: [
    { to: "in_review", label: "Send to QA", needs: "write" },
    { to: "ready", label: "Mark ready", needs: "review" },
    { to: "dismissed", label: "Dismiss", needs: "write" },
  ],
  in_review: [
    { to: "ready", label: "Approve", needs: "review" },
    { to: "changes_requested", label: "Request changes", needs: "review" },
    { to: "draft", label: "Withdraw", needs: "write" },
  ],
  changes_requested: [
    { to: "in_review", label: "Send to QA again", needs: "write" },
    { to: "draft", label: "Back to draft", needs: "write" },
  ],
  ready: [{ to: "draft", label: "Reopen for editing", needs: "write" }],
  dismissed: [{ to: "draft", label: "Restore", needs: "write" }],
};

// ---------------------------------------------------------------------------
// Remediation (after release)

export const REMEDIATION_STATUSES = ["open", "in_progress", "ready_for_retest", "resolved", "risk_accepted", "false_positive"] as const;
export type RemediationStatus = (typeof REMEDIATION_STATUSES)[number];

export const REMEDIATION_META: Record<RemediationStatus, { label: string; description: string; tone: Tone; closed: boolean }> = {
  open: { label: "Open", description: "Released to the owners, not fixed yet.", tone: "danger", closed: false },
  in_progress: { label: "In progress", description: "The owners are fixing it.", tone: "warning", closed: false },
  ready_for_retest: { label: "Ready for retest", description: "The owners say it's fixed. A tester has to verify it.", tone: "info", closed: false },
  resolved: { label: "Resolved", description: "A retest verified the fix.", tone: "success", closed: true },
  risk_accepted: { label: "Risk accepted", description: "The owner accepted the risk until a set date.", tone: "muted", closed: true },
  false_positive: { label: "False positive", description: "Not a real vulnerability after all.", tone: "muted", closed: true },
};

export function isClosed(status: string): boolean {
  return status in REMEDIATION_META && REMEDIATION_META[status as RemediationStatus].closed;
}

/** How far a finding has come, as the dot in the logo shows it. */
export const findingDot = (status: string): "found" | "fixing" | "fixed" => (isClosed(status) ? "fixed" : status === "in_progress" || status === "ready_for_retest" ? "fixing" : "found");

// ---------------------------------------------------------------------------
// SLA

export type SlaDays = Record<Severity, number | null>;
export const DEFAULT_SLA_DAYS: SlaDays = { critical: 7, high: 30, medium: 90, low: 180, info: null };

/** When a finding released at `releasedAt` has to be fixed. */
export function dueDate(severity: Severity, releasedAt: Date, sla: SlaDays = DEFAULT_SLA_DAYS): Date | null {
  const days = sla[severity];
  if (days == null) return null;
  return new Date(releasedAt.getTime() + days * 86_400_000);
}

export function isOverdue(f: { status: string; dueAt: Date | string | null }, now = new Date()): boolean {
  if (!f.dueAt || isClosed(f.status)) return false;
  return new Date(f.dueAt).getTime() < now.getTime();
}

// ---------------------------------------------------------------------------
// Content

/** Rich-text parts of a finding, in report order. Each is its own editor and Yjs fragment. */
export const NARRATIVE_FIELDS = [
  { key: "description", label: "Description", placeholder: "What is wrong, where, and why it matters to an attacker." },
  { key: "impact", label: "Impact", placeholder: "What an attacker gains, in terms the system owner cares about." },
  { key: "steps", label: "Steps to reproduce", placeholder: "Exact requests, payloads and accounts used. Someone else must be able to repeat it." },
  { key: "recommendation", label: "Recommendation", placeholder: "How to fix it properly, and what to do in the meantime." },
] as const;
export type NarrativeField = (typeof NARRATIVE_FIELDS)[number]["key"];
export const NARRATIVE_KEYS = NARRATIVE_FIELDS.map((f) => f.key) as NarrativeField[];

export const FINDING_SOURCES = ["manual", "ai", "template", "agent", "import"] as const;
export type FindingSource = (typeof FINDING_SOURCES)[number];

export const EVIDENCE_KINDS = ["image", "http", "text", "note", "file"] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_META: Record<EvidenceKind, { label: string; icon: string }> = {
  image: { label: "Screenshot", icon: "image" },
  http: { label: "HTTP request and response", icon: "arrow-left-right" },
  text: { label: "Tool output", icon: "terminal" },
  note: { label: "Plain text", icon: "text" },
  file: { label: "File", icon: "paperclip" },
};

/** Per-engagement number → "F-07"; with the engagement code → "PT-26-014-F07". */
export function findingRef(number: number, engagementCode?: string): string {
  const n = String(number).padStart(2, "0");
  return engagementCode ? `${engagementCode}-F${n}` : `F-${n}`;
}

/** Dedupe key for imported and agent findings: same tool rule on the same asset is the same finding. */
export function fingerprint(parts: (string | number | null | undefined)[]): string {
  const s = parts.map((p) => String(p ?? "").trim().toLowerCase()).join("|");
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}
