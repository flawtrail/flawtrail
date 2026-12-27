<script setup lang="ts">
import { FROM_OUTSIDE } from "@flawtrail/core";
import { Icon, TextButton } from "@flawtrail/ui";

// What happened on an engagement, newest first, as plain sentences:
// "Sofie Lund sent to QA F-02 Webhook callbacks accepted …".
export interface FeedItem {
  id: string;
  action: string;
  label: string;
  icon: string;
  group: string;
  createdAt: string;
  actor: { id: string; name: string; kind: string } | null;
  viaToken: boolean;
  /** The connected app that a person did it with. */
  app: string | null;
  finding: { id: string; ref: string | null; title: string } | null;
  metadata: Record<string, unknown> | null;
}

const props = withDefaults(defineProps<{ items: FeedItem[]; findingHref: (id: string) => string; limit?: number }>(), { limit: 12 });
const expanded = ref(false);
// Runs of the same thing by the same person (editing the report all
// afternoon) read as one line with a count.
const runs = computed(() => {
  const out: (FeedItem & { times: number })[] = [];
  for (const i of props.items) {
    const last = out[out.length - 1];
    if (last && last.action === i.action && last.actor?.id === i.actor?.id && last.finding?.id === i.finding?.id && last.app === i.app && !detail(i)) last.times++;
    else out.push({ ...i, times: 1 });
  }
  return out;
});
const shown = computed(() => (expanded.value ? runs.value : runs.value.slice(0, props.limit)));

function detail(i: FeedItem): string {
  const m = i.metadata ?? {};
  if (i.action === "changed_engagement_status" && typeof m.to === "string") return `to ${engagementStatusMeta(m.to).label.toLowerCase()}`;
  if (i.action === "imported_scan" && typeof m.created === "number") return `(${plural(m.created, "new result")})`;
  if (i.action === "imported_findings" && typeof m.created === "number") return `(${plural(m.created, "draft")})`;
  if (["used_plugin", "asked_plugin", "refused_plugin", "changed_plugin_report"].includes(i.action) && typeof m.used === "string") return `(${m.name}: ${m.used})`;
  if (i.action === "updated_checklist" && typeof m.ref === "string" && typeof m.status === "string") return `(${m.ref} ${CHECK_LABEL[m.status] ?? m.status})`;
  if (i.action.includes("report_link") && typeof m.recipient === "string") return `(for ${m.recipient})`;
  return "";
}
const CHECK_LABEL: Record<string, string> = { untested: "untested", in_progress: "in progress", pass: "passed", fail: "failed", na: "not applicable" };
// Actions that name the engagement itself rather than a finding.
const selfTarget = (i: FeedItem) => (i.finding ? "" : ["created_engagement", "deleted_engagement"].includes(i.action) ? "" : "the engagement");
</script>

<template>
  <ol v-if="items.length" class="flex flex-col">
    <li v-for="i in shown" :key="i.id" class="flex gap-3 py-2">
      <span class="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-muted" :class="i.actor?.kind === 'agent' ? 'bg-accent-soft text-accent' : 'bg-hover'">
        <Icon :name="i.actor?.kind === 'agent' ? 'bot' : i.icon" :size="13" />
      </span>
      <p class="min-w-0 flex-1 text-sm leading-snug text-ink-2">
        <template v-if="i.actor"><span class="font-medium text-ink">{{ i.actor.name }}</span>{{ " " }}{{ i.label }}{{ " " }}</template>
        <template v-else-if="FROM_OUTSIDE.has(i.action)"><span class="font-medium text-ink">Someone</span>{{ " " }}{{ i.label }}{{ " " }}</template>
        <template v-else>{{ i.label.charAt(0).toUpperCase() + i.label.slice(1) }}{{ " " }}</template>
        <NuxtLink v-if="i.finding" :to="findingHref(i.finding.id)" class="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-accent">
          <RefTag v-if="i.finding.ref" :value="i.finding.ref" class="mr-1" />{{ i.finding.title }}
        </NuxtLink>
        <span v-else-if="selfTarget(i)">{{ selfTarget(i) }}</span>
        <span v-if="detail(i)" class="text-muted">{{ " " }}{{ detail(i) }}</span>
        <span v-if="i.times > 1" class="text-muted">{{ " " }}({{ i.times }} times)</span>
        <span v-if="i.app" class="ml-1 text-xs text-faint">with {{ i.app }}</span>
        <span v-else-if="i.viaToken" class="ml-1 text-xs text-faint">via API</span>
      </p>
      <time class="shrink-0 pt-px text-xs tabular-nums text-faint" :datetime="i.createdAt" :title="fullDate(i.createdAt)">{{ timeAgo(i.createdAt) }}</time>
    </li>
  </ol>
  <p v-else class="py-2 text-sm text-faint">Nothing has happened yet.</p>
  <TextButton v-if="!expanded && runs.length > limit" class="mt-1" @click="expanded = true">Show {{ runs.length - limit }} more</TextButton>
</template>
