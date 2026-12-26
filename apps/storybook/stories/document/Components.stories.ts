import type { Meta, StoryObj } from "@storybook/vue3-vite";
import { computed } from "vue";
import { DEFAULT_THEME_TOKENS, SAMPLE_META, SAMPLE_REPORT_DATA, argDefault, build, type DocNode } from "@flawtrail/core";
import { BUILTIN_COMPONENTS, ContinuousDocument, createRenderContext } from "@flawtrail/renderer";

// The general-purpose built-in components with their default props, rendered
// by the same engine the editor and the PDF use. The report components have
// their own stories.
const meta: Meta = { title: "Document/Components", parameters: { layout: "fullscreen" } };
export default meta;

function defaults(name: string) {
  const def = BUILTIN_COMPONENTS.find((c) => c.name === name)!;
  return Object.fromEntries(def.args.map((a) => [a.key, argDefault(a)]));
}

function story(name: string, props: Record<string, unknown> = {}, [before, after] = ["Remediation is ", " according to the latest retest."]): StoryObj {
  return {
    render: () => ({
      components: { ContinuousDocument },
      setup() {
        const def = BUILTIN_COMPONENTS.find((c) => c.name === name)!;
        const doc = computed<DocNode>(() =>
          def.inline
            ? build.doc(build.p(before, build.icmp(name, { ...defaults(name), ...props }), after))
            : build.doc(build.cmp(name, { ...defaults(name), ...props })),
        );
        const ctx = createRenderContext({
          tokens: DEFAULT_THEME_TOKENS,
          meta: { ...SAMPLE_META, fields: { client: "Nordlys Energi" } },
          components: BUILTIN_COMPONENTS,
          report: SAMPLE_REPORT_DATA,
          fieldDefs: [{ id: "f1", key: "client", label: "Client", type: "text", options: [], required: false, help: "", order: 0 }],
        });
        return { doc, ctx };
      },
      template: `<div style="background: var(--sk-bg); padding: 24px"><div style="max-width: 210mm; margin: 0 auto; box-shadow: 0 1px 3px rgb(0 0 0 / .08)"><ContinuousDocument :doc="doc" :ctx="ctx" /></div></div>`,
    }),
  };
}

export const Metric = story("metric");
export const MetricRow = story("metric-row");
export const Status = story("status", { status: "at_risk" });
export const Progress = story("progress", { target: 75 });
export const Chart = story("chart", { series2: "Fixed" });
export const BarChart = story("chart", { type: "bar", title: "Open findings by system", unit: "", rows: [{ label: "Customer portal", value: 7 }, { label: "Payments API", value: 5 }, { label: "Mobile app", value: 3 }, { label: "SCADA historian", value: 2 }] });
export const LineChart = story("chart", { type: "line", series2: "Fixed" });
export const DonutChart = story("chart", { type: "donut", title: "Findings by category", rows: [{ label: "Access control", value: 11 }, { label: "Configuration", value: 7 }, { label: "Authentication", value: 4 }] });
export const Timeline = story("timeline");
export const People = story("people");
export const RiskMatrix = story("risk-matrix");
export const KeyTakeaways = story("key-takeaways");
export const PullQuote = story("quote", { attribution: "Kari Nordmann", role: "Lead tester" });
export const DocInfo = story("doc-info");
export const RevisionHistory = story("revision-history", { source: "manual", entries: [{ version: "0.9", date: "16.11.2026", author: "Kari Nordmann", changes: "Draft for QA" }, { version: "1.0", date: "20.11.2026", author: "Kari Nordmann", changes: "Delivered to the system owner" }] });
export const DateValue = story("date", { source: "custom", value: "2026-11-20" }, ["The retest was done on ", "."]);
export const Field = story("field", { field: "client" }, ["This report was written for ", "."]);
export const FieldWithoutValue = story("field", { field: "contract", fallback: "the agreed contract" }, ["The testing follows ", "."]);
