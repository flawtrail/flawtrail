import type { Meta, StoryObj } from "@storybook/vue3-vite";
import { computed, ref } from "vue";
import { COVER_LAYOUTS, SAMPLE_DOCUMENT, SAMPLE_META, SAMPLE_REPORT_DATA, SAMPLE_SECTIONS, THEME_PRESETS, composeReport, parseThemeTokens, type DocNode, type ReportData } from "@flawtrail/core";
import { BUILTIN_COMPONENTS, PagedDocument, createRenderContext } from "@flawtrail/renderer";
import { LONG_REPORT } from "./longFinding";

// The sample pentest report laid out on pages — cover, contents, chrome —
// under each theme preset. This is the same component as the print preview
// and the PDF route.
const meta: Meta = {
  title: "Document/Paged document",
  parameters: { layout: "fullscreen" },
  argTypes: {
    preset: { control: "inline-radio", options: THEME_PRESETS.map((p) => p.key) },
    cover: { control: "inline-radio", options: [...COVER_LAYOUTS] },
    language: { control: "inline-radio", options: ["en", "nb"] },
    severityStyle: { control: "inline-radio", options: ["theme", "tinted", "solid", "text"], description: "\"theme\" is what the theme itself has" },
    justify: { control: "boolean" },
    draft: { control: "boolean" },
  },
  args: { preset: "nordic", cover: "minimal", language: "en", severityStyle: "theme", justify: false, draft: true },
};
export default meta;

type Args = { preset: string; cover: string; language: "en" | "nb"; severityStyle: "theme" | "tinted" | "solid" | "text"; justify: boolean; draft: boolean };

function paged(doc: DocNode, report: ReportData): StoryObj<Args> {
  return {
    render: (args) => ({
      components: { PagedDocument },
      setup() {
        const info = ref("");
        const ctx = computed(() => {
          const byFirm = args.preset === "perimeter";
          const preset = (THEME_PRESETS.find((p) => p.key === args.preset)?.tokens ?? {}) as Record<"cover" | "typography" | "severity", object | undefined>;
          const tokens = parseThemeTokens({
            ...preset,
            identity: { companyName: byFirm ? "Fjord Security" : "Nordlys Energi" },
            cover: { ...preset.cover, layout: args.cover },
            typography: { ...preset.typography, justify: args.justify },
            severity: { ...preset.severity, ...(args.severityStyle !== "theme" && { style: args.severityStyle }) },
          });
          return createRenderContext({ tokens, meta: { ...SAMPLE_META, ...(byFirm && { customer: "Nordlys Energi", author: "Fjord Security" }), language: args.language, status: args.draft ? "draft" : "final" }, components: BUILTIN_COMPONENTS, report });
        });
        const onDone = (r: { pages: unknown[]; ms: number }) => (info.value = `${r.pages.length} pages in ${r.ms} ms`);
        return { ctx, doc, info, onDone };
      },
      template: `
        <div class="sb-paged">
          <p class="sb-paged-info" data-testid="paged-info">{{ info }}</p>
          <PagedDocument :doc="doc" :ctx="ctx" @paginated="onDone" />
        </div>`,
    }),
  };
}

export const Sample = paged(SAMPLE_DOCUMENT, SAMPLE_REPORT_DATA);

/** A finding several pages long: it must break between blocks, never be clipped. */
export const LongFinding = paged(
  composeReport(
    SAMPLE_SECTIONS.filter((s) => s.id === "overview" || s.id === "findings"),
    LONG_REPORT,
  ),
  LONG_REPORT,
);

/** A theme written as code: its own cover, finding blocks, page furniture and last page. */
export const ThemeAsCode: StoryObj<Args> = { ...paged(SAMPLE_DOCUMENT, SAMPLE_REPORT_DATA), args: { preset: "assurance" } };

/** How far that goes: every drawing in it is made from the findings by its templates. */
export const DrawnFromTheFindings: StoryObj<Args> = { ...paged(SAMPLE_DOCUMENT, SAMPLE_REPORT_DATA), args: { preset: "fathom" } };

/** The report of a firm that tests others: a floor plan, and a page their customer can show. */
export const FromATestingFirm: StoryObj<Args> = { ...paged(SAMPLE_DOCUMENT, SAMPLE_REPORT_DATA), args: { preset: "perimeter" } };

const RETESTED: ReportData = {
  ...SAMPLE_REPORT_DATA,
  findings: SAMPLE_REPORT_DATA.findings.map((f, i) => ({
    ...f,
    status: (["resolved", "ready_for_retest", "in_progress", "risk_accepted"] as const)[i]!,
    retest: i === 0 ? { result: "passed", date: "2026-12-03", tester: "Jonas Berg", note: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "The same request now answers 404, for both test customers." }] }] } } : null,
  })),
};
/** The same report again after a retest: every dot has the colour of how far its finding has come. */
export const AfterTheRetest: StoryObj<Args> = { ...paged(composeReport(SAMPLE_SECTIONS, RETESTED), RETESTED), args: { preset: "flawtrail" } };
