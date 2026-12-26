import { SEVERITIES, SEVERITY_META, type Severity, type SeverityCounts } from "@flawtrail/core";

// What the charts of Insights and the home page have in common.

// Severity colours for charts: the app's severity marks, validated as a set
// for colour-blind separation in both modes (packages/ui/src/styles/index.css).
// Medium sits under 3:1 on the light page, so every chart prints its numbers
// or has a table view.
export const SEV_CHART: Record<Severity, string> = {
  critical: "var(--sk-sev-critical)",
  high: "var(--sk-sev-high)",
  medium: "var(--sk-sev-medium)",
  low: "var(--sk-sev-low)",
  info: "var(--sk-sev-info)",
};
export const SEV_SERIES = SEVERITIES.map((s) => ({ name: SEVERITY_META[s].label, color: SEV_CHART[s], tableOnly: s === "info" }));

/** Findings per week or month, for StackedColumns with SEV_SERIES. */
export const foundColumns = (found: (SeverityCounts & { start: string })[], unit: "week" | "month") =>
  found.map((p, i, all) => {
    const d = new Date(p.start);
    const month = unit === "month";
    const showYear = month && (d.getUTCMonth() === 0 || i === 0) && all.length > 1;
    return {
      label: month ? d.toLocaleDateString("en-GB", { month: "short", year: showYear ? "2-digit" : undefined, timeZone: "UTC" }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
      full: month ? d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : `Week of ${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`,
      values: SEVERITIES.map((s) => p[s]),
    };
  });

/** "2 critical, 1 low": what a bar that counts findings is made of. */
export const severityParts = (counts: SeverityCounts): string => SEVERITIES.filter((s) => counts[s]).map((s) => `${counts[s]} ${SEVERITY_META[s].label.toLowerCase()}`).join(", ");
