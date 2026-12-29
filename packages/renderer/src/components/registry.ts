import { markRaw, type Component } from "vue";
import { BUILTIN_CATALOGUE, type ThemeTokens } from "@flawtrail/core";
import type { ComponentDef } from "../context";
import { buildComponentRegistry, type CustomComponentSource } from "../custom";
import { renderBlocks } from "../nodes/render";
import Metric from "./Metric.vue";
import MetricRow from "./MetricRow.vue";
import Status from "./Status.vue";
import Progress from "./Progress.vue";
import Chart from "./Chart.vue";
import Timeline from "./Timeline.vue";
import People from "./People.vue";
import RiskMatrix from "./RiskMatrix.vue";
import DocInfo from "./DocInfo.vue";
import Field from "./Field.vue";
import DateValue from "./DateValue.vue";
import KeyTakeaways from "./KeyTakeaways.vue";
import RevisionHistory from "./RevisionHistory.vue";
import PullQuote from "./PullQuote.vue";
import SeveritySummary from "./SeveritySummary.vue";
import FindingsTable from "./FindingsTable.vue";
import Finding from "./Finding.vue";
import FindingDetails from "./FindingDetails.vue";
import ActivityLog from "./ActivityLog.vue";
import AttackPath from "./AttackPath.vue";
import AttackPaths from "./AttackPaths.vue";
import ScopeTable from "./ScopeTable.vue";
import SeverityScale from "./SeverityScale.vue";

const VUE: Record<string, Component> = {
  "severity-summary": SeveritySummary,
  "findings-table": FindingsTable,
  "finding-details": FindingDetails,
  finding: Finding,
  "attack-paths": AttackPaths,
  "attack-path": AttackPath,
  "scope-table": ScopeTable,
  "activity-log": ActivityLog,
  "severity-scale": SeverityScale,
  metric: Metric,
  "metric-row": MetricRow,
  status: Status,
  progress: Progress,
  chart: Chart,
  timeline: Timeline,
  people: People,
  "risk-matrix": RiskMatrix,
  "key-takeaways": KeyTakeaways,
  quote: PullQuote,
  "doc-info": DocInfo,
  "revision-history": RevisionHistory,
  field: Field,
  date: DateValue,
};

export const BUILTIN_COMPONENTS: ComponentDef[] = BUILTIN_CATALOGUE.map((d) => ({ ...d, component: markRaw(VUE[d.name]!) }));

export function builtinComponent(name: string): ComponentDef | undefined {
  return BUILTIN_COMPONENTS.find((c) => c.name === name);
}

/**
 * Every component a report in this theme can have: the built-in ones, `library`,
 * the organisation's own, and those the theme brings along or draws its own way.
 * `without` leaves some of the theme's out, by what a report calls them. Of the
 * tokens only the code counts.
 */
export function reportComponents(tokens: Pick<ThemeTokens, "code"> | null | undefined, library: CustomComponentSource[] | null | undefined, { without }: { without?: readonly string[] } = {}): ComponentDef[] {
  return buildComponentRegistry(BUILTIN_COMPONENTS, library, { code: tokens?.code, without, blocks: renderBlocks });
}
