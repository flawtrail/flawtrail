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

const GB = 1024 ** 3;
/** What takes up space, on Settings → Status. */
export const StorageUse = show(`<div class="max-w-4xl"><StorageUse :use="use" /></div>`, () => ({
  use: {
    parts: [
      { key: "evidence", size: 12.6 * GB, inside: [{ key: "pictures", size: 7.9 * GB, count: 3912 }, { key: "files", size: 2.8 * GB, count: 486 }, { key: "copies", size: 1.9 * GB }] },
      { key: "inventory", size: 8.9 * GB, inside: [{ key: "pictures", size: 3.4 * GB, count: 6120 }, { key: "assets", size: 2.7 * GB }, { key: "originals", size: 1.2 * GB, count: 640 }, { key: "history", size: 1.0 * GB, count: 1_400_000 }, { key: "sources", size: 0.6 * GB }] },
      { key: "backups", size: 6.2 * GB, inside: [] },
      { key: "reports", size: 2.4 * GB, inside: [] },
      { key: "work", size: 0.9 * GB, inside: [{ key: "texts", size: 0.6 * GB }, { key: "audit", size: 0.3 * GB }] },
      { key: "extras", size: 0.4 * GB, inside: [] },
    ],
    counts: { pictures: 3912, files: 486, assets: 485_920, backups: 11, reports: 231, themes: 12, plugins: 9 },
    disk: { free: 36.5 * GB, total: 80 * GB },
    tips: [
      { key: "backups", count: 11, size: 6.2 * GB, days: 7, weeks: 4 },
      { key: "history", count: 1_400_000, size: 1.0 * GB },
      { key: "originals", count: 412, size: 0.76 * GB },
    ],
  },
}));

/** The open findings on Home. */
export const HomePosture = show(`<HomePosture class="max-w-sm" :open="{ critical: 1, high: 4, medium: 9, low: 6, info: 2 }" :overdue="3" />`);
export const HomePostureWithoutFindings = show(`<HomePosture class="max-w-sm" :open="{ critical: 0, high: 0, medium: 0, low: 0, info: 0 }" :overdue="0" />`);
