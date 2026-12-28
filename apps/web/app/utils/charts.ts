import { SEVERITIES, type Severity, type SeverityCounts } from "@flawtrail/core";
import { formatDate } from "./format";
import { sevLabel } from "./sec";
import { $t } from "./text";

// What the charts of Insights and the home page have in common.

// Severity colours for charts: the app's severity marks, validated as a set
// for colour-blind separation in both modes (packages/design/src/styles/tokens.css).
// Medium sits under 3:1 on the light page, so every chart prints its numbers
// or has a table view.
export const SEV_CHART: Record<Severity, string> = {
  critical: "var(--sk-sev-critical)",
  high: "var(--sk-sev-high)",
  medium: "var(--sk-sev-medium)",
  low: "var(--sk-sev-low)",
  info: "var(--sk-sev-info)",
};
export const sevSeries = () => SEVERITIES.map((s) => ({ name: sevLabel(s), color: SEV_CHART[s], tableOnly: s === "info" }));

/** Findings per week or month, for StackedColumns with sevSeries(). */
export const foundColumns = (found: (SeverityCounts & { start: string })[], unit: "week" | "month") =>
  found.map((p, i, all) => {
    const d = new Date(p.start);
    const month = unit === "month";
    const showYear = month && (d.getUTCMonth() === 0 || i === 0) && all.length > 1;
    return {
      label: month ? formatDate(d, { month: "short", year: showYear ? "2-digit" : undefined }) : formatDate(d),
      full: month ? formatDate(d, { month: "long", year: "numeric" }) : $t("home.months.weekOf", { date: formatDate(d, { day: "numeric", month: "long", year: "numeric" }) }),
      values: SEVERITIES.map((s) => p[s]),
    };
  });

/** "2 critical, 1 low": what a bar that counts findings is made of. */
export const severityParts = (counts: SeverityCounts): string => SEVERITIES.filter((s) => counts[s]).map((s) => $t(`terms.severityCount.${s}`, { count: counts[s] })).join(", ");
