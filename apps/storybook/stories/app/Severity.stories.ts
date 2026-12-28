import type { Meta } from "@storybook/vue3-vite";
import { ENGAGEMENT_STATUS_META, FINDING_STATE_META, REMEDIATION_META, SEVERITIES } from "@flawtrail/core";
import { show } from "../show";

// How findings and engagements stand, the same in every list and on every page.
const meta: Meta = { title: "App/Severity and status" };
export default meta;

/** A day some days from now, or before it. */
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/** `pill` in lists, `dot` and `square` where space is tight, `solid` at the top of a finding. */
export const SeverityBadge = show(
  `<div class="grid justify-start gap-3">
    <div class="flex flex-wrap gap-2"><SeverityBadge v-for="s in SEVERITIES" :key="s" :severity="s" /></div>
    <div class="flex flex-wrap gap-2"><SeverityBadge v-for="s in SEVERITIES" :key="s" :severity="s" variant="solid" /></div>
    <div class="flex flex-wrap gap-4"><SeverityBadge v-for="s in SEVERITIES" :key="s" :severity="s" variant="dot" /></div>
    <div class="flex flex-wrap gap-2"><SeverityBadge v-for="s in SEVERITIES" :key="s" :severity="s" variant="square" /></div>
    <div class="flex flex-wrap gap-2"><SeverityBadge severity="critical" :score="9.3" /><SeverityBadge severity="high" short /></div>
    <!-- Rated above or below what the CVSS score gives. -->
    <div class="flex flex-wrap gap-2"><SeverityBadge severity="high" variant="solid" :score="6.5" /><SeverityBadge severity="medium" variant="solid" :score="8.1" /><SeverityBadge severity="low" :score="4.3" /></div>
  </div>`,
  () => ({ SEVERITIES }),
);

export const SeverityBar = show(
  `<div class="grid max-w-md gap-4">
    <SeverityBar :counts="{ critical: 1, high: 3, medium: 7, low: 4, info: 2 }" />
    <SeverityBar :counts="{ critical: 1, high: 3, medium: 7, low: 4, info: 2 }" size="md" show-info />
    <SeverityBar :counts="{ critical: 0, high: 0, medium: 2, low: 0, info: 0 }" :bar="false" />
    <SeverityBar :counts="{ critical: 0, high: 0, medium: 0, low: 0, info: 0 }" />
  </div>`,
);

export const CvssBadge = show(`
  <div class="flex items-center gap-6">
    <CvssBadge :cvss="{ score: 9.3, version: '4.0', vector: 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N' }" />
    <CvssBadge :cvss="{ score: 5.4, version: '3.1', vector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N' }" />
    <CvssBadge :cvss="{ score: 6.5, version: '3.1', vector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N' }" rated="high" />
    <CvssBadge :cvss="null" />
  </div>`);

/** Where a finding is on its way to the report. Only the team sees it. */
export const FindingStateBadge = show(`<div class="flex flex-wrap gap-5"><FindingStateBadge v-for="s in states" :key="s" :state="s" /></div>`, () => ({ states: Object.keys(FINDING_STATE_META) }));

/** How many TODOs are left in a text. It goes to the first one. */
export const TodoBadge = show(`<div class="flex gap-3"><TodoBadge :count="1" /><TodoBadge :count="12" to="#" /></div>`);

/** What the owner of the system does about it. */
export const RemediationBadge = show(`<div class="flex flex-wrap gap-2"><RemediationBadge v-for="s in statuses" :key="s" :status="s" /></div>`, () => ({ statuses: Object.keys(REMEDIATION_META) }));

export const EngagementStatusBadge = show(`<div class="flex flex-wrap gap-5"><EngagementStatusBadge v-for="s in statuses" :key="s" :status="s" /></div>`, () => ({ statuses: Object.keys(ENGAGEMENT_STATUS_META) }));

/** Beside the status of an engagement in a list, when nothing in it can be read. */
export const LockedMark = show(`<div class="flex items-center gap-5"><EngagementStatusBadge status="closed" /><LockedMark /></div>`);

export const DueDate = show(
  `<table class="text-sm"><tbody>
    <tr v-for="[name, at, status] in rows" :key="name"><th class="py-1.5 pr-8 text-left font-normal text-muted">{{ name }}</th><td class="pr-8"><DueDate :due-at="at" :status="status" /></td><td><DueDate :due-at="at" :status="status" compact /></td></tr>
  </tbody></table>`,
  () => ({ rows: [["Past the deadline", day(-5), "open"], ["Today", day(0), "open"], ["This week", day(3), "in_progress"], ["Later", day(40), "open"], ["None set", null, "open"], ["Solved, so nothing", day(-5), "resolved"]] }),
);

export const RefTag = show(`<div class="flex items-center gap-6"><RefTag value="PT-26-014-F03" /><RefTag value="PT-26-014" muted /><RefTag :value="null" /></div>`);

/** The classification of a document. */
export const LabelChip = show(`<div class="flex gap-5"><LabelChip v-for="l in ['public', 'internal', 'confidential', 'restricted']" :key="l" :label="l" /></div>`);

/** The spread of open findings. `highlighted` is the one the pointer is on in the list beside it. */
export const SeverityRing = show(
  `<div class="flex flex-wrap items-center gap-8"><SeverityRing v-for="(r, i) in rings" :key="i" :counts="r" :highlighted="i === 1 ? 'medium' : null" class="size-36" /></div>`,
  () => ({
    rings: [
      { critical: 0, high: 2, medium: 3, low: 1, info: 0 },
      { critical: 1, high: 4, medium: 9, low: 6, info: 2 },
      { critical: 1, high: 0, medium: 400, low: 300, info: 0 },
      { critical: 0, high: 0, medium: 5, low: 0, info: 0 },
      { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
    ],
  }),
);
