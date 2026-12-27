import { markRaw, type Component } from "vue";
import type { ComponentDef } from "../context";
import { BUILTIN_CATALOGUE } from "./catalogue";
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
