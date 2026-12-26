import { bySeverity, type Severity } from "@flawtrail/core";

export interface PathFinding { id: string; ref: string | null; title: string; severity: string; state: string | null }

export interface AttackPathData {
  id: string;
  title: string;
  severity: Severity;
  outcome: string;
  inReport: boolean;
  /** The scanner or tool that proposed it, or nothing when a person wrote it. */
  source: string;
  updatedAt: string;
  steps: { id: string; title: string; text: string; finding: PathFinding | null }[];
}

/** What is sent to save one. */
export interface AttackPathDraft extends Pick<AttackPathData, "title" | "severity" | "outcome" | "inReport"> {
  steps: { findingId: string | null; title: string; text: string }[];
}

export const MAX_STEPS = 30;

export const draftOf = ({ title, severity, outcome, inReport, steps }: AttackPathData): AttackPathDraft => ({
  title, severity, outcome, inReport, steps: steps.map((s) => ({ findingId: s.finding?.id ?? null, title: s.title, text: s.text })),
});

/** What small problems add up to is at least as bad as the worst of them. */
export const worstSeverity = (findings: { severity: string }[]) => ([...findings].sort(bySeverity)[0]?.severity ?? null) as Severity | null;

/** Findings the report leaves out, because they haven't passed QA. The step stays, without them. */
export const notInReport = (p: AttackPathData): PathFinding[] => p.steps.flatMap((s) => (s.finding && s.finding.state !== "ready" ? [s.finding] : []));
