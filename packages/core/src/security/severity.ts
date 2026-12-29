// Severity: the one scale every finding, chart, SLA and report shares.

export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_META: Record<Severity, { label: string; short: string; rank: number }> = {
  critical: { label: "Critical", short: "C", rank: 4 },
  high: { label: "High", short: "H", rank: 3 },
  medium: { label: "Medium", short: "M", rank: 2 },
  low: { label: "Low", short: "L", rank: 1 },
  info: { label: "Informational", short: "I", rank: 0 },
};

export function isSeverity(v: unknown): v is Severity {
  return typeof v === "string" && (SEVERITIES as readonly string[]).includes(v);
}

/** Sort comparator: most severe first. */
export function bySeverity<T extends { severity: string }>(a: T, b: T): number {
  return rank(b.severity) - rank(a.severity);
}

export function rank(s: string): number {
  return isSeverity(s) ? SEVERITY_META[s].rank : -1;
}

/** The qualitative rating CVSS (3.x and 4.0) gives a base score. */
export function severityFromScore(score: number | null | undefined): Severity | null {
  if (score == null || Number.isNaN(score)) return null;
  if (score >= 9) return "critical";
  if (score >= 7) return "high";
  if (score >= 4) return "medium";
  if (score > 0) return "low";
  return "info";
}

/** Where a severity isn't the one its CVSS score gives: the one CVSS gives, and whether it was rated above that or below. */
export function cvssShift(severity: string, score: number | null | undefined): { from: Severity; raised: boolean } | null {
  const from = severityFromScore(score);
  return from && isSeverity(severity) && from !== severity ? { from, raised: rank(severity) > rank(from) } : null;
}

export type SeverityCounts = Record<Severity, number>;

export function emptyCounts(): SeverityCounts {
  return { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
}

export function countBySeverity(items: readonly { severity: string }[]): SeverityCounts {
  const c = emptyCounts();
  for (const i of items) if (isSeverity(i.severity)) c[i.severity]++;
  return c;
}
