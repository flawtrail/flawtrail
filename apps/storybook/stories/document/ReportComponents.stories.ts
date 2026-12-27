import type { Meta, StoryObj } from "@storybook/vue3-vite";
import { computed } from "vue";
import { SAMPLE_META, SAMPLE_REPORT_DATA, SEVERITIES, argDefault, build, parseThemeTokens, type DocNode, type ReportData } from "@flawtrail/core";
import { BUILTIN_COMPONENTS, ContinuousDocument, DocumentRoot, createRenderContext } from "@flawtrail/renderer";
import SeverityChipComponent from "../../../../packages/renderer/src/components/SeverityChip.vue";
import { LONG_REPORT } from "./longFinding";

// The report components: everything a pentest report generates from the
// engagement's data, rendered by the same engine as the editor and the PDF.
const meta: Meta = {
  title: "Document/Report components",
  parameters: { layout: "fullscreen" },
  argTypes: {
    severityStyle: { control: "inline-radio", options: ["tinted", "solid", "text"] },
    tableStyle: { control: "inline-radio", options: ["lines", "grid", "minimal", "striped"] },
    language: { control: "inline-radio", options: ["en", "nb"] },
  },
  args: { severityStyle: "tinted", tableStyle: "lines", language: "en" },
};
export default meta;

type Args = { severityStyle: "tinted" | "solid" | "text"; tableStyle: "lines" | "grid" | "minimal" | "striped"; language: "en" | "nb" };

function defaults(name: string) {
  const def = BUILTIN_COMPONENTS.find((c) => c.name === name)!;
  return Object.fromEntries(def.args.map((a) => [a.key, argDefault(a)]));
}

function story(name: string, props: Record<string, unknown> = {}, report: ReportData = SAMPLE_REPORT_DATA): StoryObj<Args> {
  return {
    render: (args) => ({
      components: { ContinuousDocument },
      setup() {
        const doc = computed<DocNode>(() => build.doc(build.cmp(name, { ...defaults(name), ...props })));
        const ctx = computed(() =>
          createRenderContext({
            tokens: parseThemeTokens({ severity: { style: args.severityStyle }, tables: { style: args.tableStyle } }),
            meta: { ...SAMPLE_META, language: args.language },
            components: BUILTIN_COMPONENTS,
            report,
          }),
        );
        return { doc, ctx };
      },
      template: `<div style="background: var(--sk-bg); padding: 24px"><div style="max-width: 210mm; margin: 0 auto; box-shadow: 0 1px 3px rgb(0 0 0 / .08)"><ContinuousDocument :doc="doc" :ctx="ctx" /></div></div>`,
    }),
  };
}

const released: ReportData = {
  ...SAMPLE_REPORT_DATA,
  findings: SAMPLE_REPORT_DATA.findings.map((f, i) => ({
    ...f,
    status: (["in_progress", "ready_for_retest", "resolved", "risk_accepted"] as const)[i] ?? "open",
    retest: i === 2 ? { result: "passed" as const, date: "2026-12-10", tester: "Jonas Berg", note: build.doc(build.p("The cookie is now set with SameSite=Lax.")) } : null,
  })),
};

export const SeveritySummary = story("severity-summary");
export const SeveritySummaryOpenOnly = story("severity-summary", { show: "open" }, released);
export const FindingsTable = story("findings-table");
export const FindingsTableWithStatus = story("findings-table", {}, released);
export const Finding = story("finding", { id: "s1" });
export const FindingWithRetest = story("finding", { id: "s3" }, released);
export const LongFinding = story("finding", { id: "long" }, LONG_REPORT);
export const FindingDetails = story("finding-details");
export const AttackPath = story("attack-path", { id: "a1" });
export const AttackPaths = story("attack-paths");
export const ScopeTable = story("scope-table");
export const ActivityLog = story("activity-log");
export const ActivityLogWithCommands = story("activity-log", { showCommands: true, zone: "Europe/Oslo" });
export const SeverityScale = story("severity-scale");

/** The severity in every one of these, in the three styles a theme can choose. */
export const SeverityChip: StoryObj<Args> = {
  render: (args) => ({
    components: { DocumentRoot, SeverityChip: SeverityChipComponent },
    setup: () => ({
      SEVERITIES,
      styles: computed(() => (["tinted", "solid", "text"] as const).map((style) => createRenderContext({ tokens: parseThemeTokens({ severity: { style } }), meta: { ...SAMPLE_META, language: args.language }, components: BUILTIN_COMPONENTS }))),
    }),
    template: `<div style="display: grid; gap: 16px; padding: 24px; background: #fff"><DocumentRoot v-for="(ctx, i) in styles" :key="i" :ctx="ctx"><span style="display: inline-flex; gap: 12px"><SeverityChip v-for="s in SEVERITIES" :key="s" :severity="s" :ctx="ctx" /></span></DocumentRoot></div>`,
  }),
};
