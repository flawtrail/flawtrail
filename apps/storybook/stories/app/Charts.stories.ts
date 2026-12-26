import type { Meta } from "@storybook/vue3-vite";
import { show } from "../show";

const meta: Meta = { title: "App/Charts" };
export default meta;

/** Ranked bars for one series. */
export const BarList = show(
  `<div class="grid max-w-xl gap-8"><BarList :items="weaknesses" name-width="18rem" /><BarList :items="[]" empty="No findings in this period." /></div>`,
  () => ({
    weaknesses: [
      { name: "Improper access control", code: "CWE-284", count: 14, to: "/findings?cwe=284" },
      { name: "Cross-site scripting", code: "CWE-79", count: 9, to: "/findings?cwe=79" },
      { name: "Authorization bypass through a key the user controls", code: "CWE-639", count: 6 },
      { name: "Cleartext transmission", code: "CWE-319", count: 0 },
    ],
  }),
);

/** Counts over time, with the same numbers as a table. */
export const StackedColumns = show(
  `<div class="max-w-3xl"><StackedColumns title="Findings per month" :data="months" :series="[{ name: 'Solved', color: 'var(--viz-1)' }, { name: 'Open', color: 'var(--viz-2)' }]" /></div>`,
  () => ({
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((label, i) => ({ label, full: `${label} 2026`, values: [[6, 9, 4, 11, 8, 3, 0, 5, 12, 9, 7, 2][i]!, [0, 1, 0, 2, 1, 1, 0, 3, 4, 6, 9, 5][i]!] })),
  }),
);

/** The open findings on Home. */
export const HomePosture = show(`<HomePosture class="max-w-sm" :open="{ critical: 1, high: 4, medium: 9, low: 6, info: 2 }" :overdue="3" />`);
export const HomePostureWithoutFindings = show(`<HomePosture class="max-w-sm" :open="{ critical: 0, high: 0, medium: 0, low: 0, info: 0 }" :overdue="0" />`);
