import type { Meta } from "@storybook/vue3-vite";
import { ref } from "vue";
import { ICON_NAMES } from "@flawtrail/ui";
import { show } from "../show";

const meta: Meta = { title: "UI/Display" };
export default meta;

export const Badge = show(`
  <div class="flex flex-wrap gap-2">
    <Badge>Template</Badge><Badge tone="info">Reviewed</Badge><Badge tone="accent">Default</Badge><Badge tone="success">Published</Badge>
    <Badge tone="warning">Unpublished changes</Badge><Badge tone="attention">Ready for retest</Badge><Badge tone="danger">Blocked</Badge><Badge tone="muted">Off</Badge>
    <Badge color="#fff" background="#a8443a">Confidential</Badge>
  </div>`);

/** The logo. On a finding, the dot in the browser tab goes from red to amber to green. */
export const ProductMark = show(`
  <div class="flex items-end gap-6">
    <ProductMark :size="96" /><ProductMark dot="fixing" :size="96" /><ProductMark dot="fixed" :size="96" />
    <ProductMark :size="34" /><ProductMark :size="20" />
  </div>`);

/** `drawn` lets the logo draw itself once, where people arrive: the sign-in page and the website. */
export const ProductMarkDrawn = show(`<ProductMark drawn :size="96" />`);

export const StatusMark = show(`
  <div class="grid gap-4">
    <div class="flex flex-wrap gap-4">
      <StatusMark tone="neutral" label="Draft" /><StatusMark tone="info" label="In review" /><StatusMark tone="warning" label="Changes requested" />
      <StatusMark tone="success" label="Approved" /><StatusMark tone="accent" label="Published" /><StatusMark tone="danger" label="Failed" /><StatusMark tone="muted" label="Archived" />
    </div>
    <div class="flex flex-wrap gap-4"><StatusMark size="xs" tone="info" label="In review" /><StatusMark size="xs" tone="success" label="Approved" /></div>
  </div>`);

export const Tag = show(`<div class="flex flex-wrap gap-1.5"><Tag>web</Tag><Tag>access control</Tag><Tag>Norsk</Tag><Tag>Archived</Tag></div>`);

export const Avatar = show(`
  <div class="flex items-center gap-3">
    <Avatar name="Ingrid Solberg" :size="18" /><Avatar name="Jonas Berg" /><Avatar name="Kari Nordmann" :size="28" /><Avatar name="Ola Hansen" :size="40" /><Avatar name="Sara" :size="28" color="#1f5a6e" />
  </div>`);

export const AvatarStack = show(
  `<div class="flex items-center gap-8"><AvatarStack :people="people.slice(0, 2)" /><AvatarStack :people="people" :max="3" /><AvatarStack :people="people" :size="28" /></div>`,
  () => ({ people: ["Ingrid Solberg", "Jonas Berg", "Kari Nordmann", "Ola Hansen", "Sara Lie"].map((name) => ({ name })) }),
);

/** Every name an icon can have. */
export const Icon = show(
  `<ul class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-3 gap-y-2.5 text-xs text-muted"><li v-for="n in names" :key="n" class="flex min-w-0 items-center gap-2"><Icon :name="n" class="text-ink" /><span class="truncate" :title="n">{{ n }}</span></li></ul>`,
  () => ({ names: ICON_NAMES }),
);

export const Kbd = show(`<p class="text-sm text-muted">Open the palette with <Kbd shortcut="Mod+K" />, send with <Kbd shortcut="Mod+Enter" />, leave with <Kbd shortcut="Esc" />.</p>`);

export const Tabs = show(
  `<div class="max-w-96 rounded-lg border border-line bg-panel">
    <Tabs v-model="tab" aria-label="Engagement" :tabs="[{ label: 'Properties', value: 'props' }, { label: 'Comments', value: 'comments', count: 3 }, { label: 'History', value: 'history', icon: 'history' }]" />
    <p class="p-4 text-sm text-muted">Nobody has commented on this section.</p>
  </div>`,
  () => ({ tab: ref("comments") }),
);

/** Tabs that don't fit scroll sideways, and fade where there are more. */
export const TabsInNarrowPanel = show(
  `<div class="w-64 rounded-lg border border-line bg-panel"><Tabs v-model="tab" aria-label="Engagement" :tabs="['Overview', 'Findings', 'Scope', 'Checklists', 'Journal', 'Report'].map((label) => ({ label, value: label }))" /></div>`,
  () => ({ tab: ref("Scope") }),
);

export const CodeSample = show(
  `<div class="grid max-w-xl gap-4"><CodeSample>Authorization: Bearer sk_…</CodeSample><CodeSample class="max-h-40">{{ long }}</CodeSample></div>`,
  () => ({ long: JSON.stringify({ event: "finding.released", engagement: "PT-26-014", finding: { ref: "F-03", title: "Any merchant can refund another merchant's payments", severity: "high", system: { key: "PAY", name: "Payments API", owner: "Nordlys Energi" } } }, null, 2) }),
);
