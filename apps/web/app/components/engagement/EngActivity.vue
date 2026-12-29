<script setup lang="ts">
import { FROM_OUTSIDE, type ActivityAction } from "@flawtrail/core";
import { Icon, TextButton } from "@flawtrail/ui";

// What happened on an engagement, newest first, as plain sentences:
// "Sofie Lund sent to QA F-02 Webhook callbacks accepted …".
export interface FeedItem {
  id: string;
  action: ActivityAction;
  icon: string;
  group: string;
  createdAt: string;
  actor: { id: string; name: string; kind: string } | null;
  viaToken: boolean;
  /** The connected app that a person did it with. */
  app: string | null;
  finding: { id: string; ref: string | null; title: string } | null;
  /** It was about a finding that has been deleted since. */
  gone: boolean;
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
  if (i.action === "changed_engagement_status" && typeof m.to === "string") return $t("activity.feed.toStatus", { status: engagementStatusMeta(m.to).label.toLowerCase() });
  if (i.action === "imported_scan" && typeof m.created === "number") return $t("activity.feed.results", { count: m.created });
  if (i.action === "imported_findings" && typeof m.created === "number") return $t("activity.feed.drafts", { count: m.created });
  if (["used_plugin", "asked_plugin", "refused_plugin", "cancelled_plugin", "changed_plugin_report"].includes(i.action) && typeof m.used === "string") return `(${m.name}: ${m.used})`;
  if (i.action === "updated_checklist" && typeof m.ref === "string" && isCheck(m.status)) return $t(`activity.feed.checked.${m.status}`, { item: m.ref });
  if (i.action === "updated_scope") return scopeNews(m);
  if (i.action.includes("report_link") && typeof m.recipient === "string") return $t("activity.feed.forSomebody", { name: m.recipient });
  return "";
}
/** Above all what nobody may test any more. */
const SCOPE_NEWS = ["nowOutOfScope", "noLongerInScope", "nowInScope", "noLongerOutOfScope"] as const;
const SCOPE_SHOWN = 5;
function scopeNews(m: Record<string, unknown>): string {
  const lists = SCOPE_NEWS.map((k) => ({ k, targets: Array.isArray(m[k]) ? (m[k] as unknown[]).map(String) : [] })).filter((l) => l.targets.length);
  const more = lists.reduce((n, l) => n + Math.max(0, l.targets.length - SCOPE_SHOWN), typeof m.andMore === "number" ? m.andMore : 0);
  const told = [...lists.map(({ k, targets }) => $t(`activity.feed.scope.${k}`, { targets: targets.slice(0, SCOPE_SHOWN).join(", ") })), ...(more ? [$t("activity.feed.scope.more", { count: more })] : [])];
  return told.length ? `(${told.join("; ")})` : "";
}
const CHECKS = ["untested", "in_progress", "pass", "fail", "na"] as const;
const isCheck = (s: unknown): s is (typeof CHECKS)[number] => (CHECKS as readonly unknown[]).includes(s);
/** Nobody, when Flawtrail did it by itself. */
const by = (i: FeedItem) => i.actor?.name ?? (FROM_OUTSIDE.has(i.action) ? $t("activity.feed.someone") : "");
/** Making it is said without its name: this is its own page. A deleted finding is nowhere to link to. */
const told = (i: FeedItem) => {
  if (i.action === "created_engagement") return "activity.feed.created";
  if (i.action === "deleted_finding") return "activity.feed.deletedFinding";
  return i.gone && i.action === "created_finding" ? "activity.feed.createdFinding" : (`activity.did.${i.action}` as const);
};
</script>

<template>
  <ol v-if="items.length" class="flex flex-col">
    <li v-for="i in shown" :key="i.id" class="flex gap-3 py-2">
      <span class="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-muted" :class="i.actor?.kind === 'agent' ? 'bg-accent-soft text-accent' : 'bg-hover'">
        <Icon :name="i.actor?.kind === 'agent' ? 'bot' : i.icon" :size="13" />
      </span>
      <p :class="['min-w-0 flex-1 text-sm leading-snug text-ink-2', !by(i) && 'first-letter:uppercase']">
        <template v-if="by(i)"><span class="font-medium text-ink">{{ by(i) }}</span>{{ " " }}</template>
        <TextParts :text="told(i)">
          <template #what>
            <NuxtLink v-if="i.finding" :to="findingHref(i.finding.id)" class="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-accent">
              <RefTag v-if="i.finding.ref" :value="i.finding.ref" class="mr-1" />{{ i.finding.title }}
            </NuxtLink>
            <template v-else>{{ $t(i.gone ? "activity.feed.goneFinding" : "activity.feed.theEngagement") }}</template>
          </template>
        </TextParts>
        <span v-if="detail(i)" class="text-muted [overflow-wrap:anywhere]">{{ " " }}{{ detail(i) }}</span>
        <span v-if="i.times > 1" class="text-muted">{{ " " }}{{ $t("activity.feed.times", { count: i.times }) }}</span>
        <span v-if="i.app" class="ml-1 text-xs text-faint">{{ $t("activity.feed.withApp", { app: i.app }) }}</span>
        <span v-else-if="i.viaToken" class="ml-1 text-xs text-faint">{{ $t("activity.feed.viaApi") }}</span>
      </p>
      <time class="shrink-0 pt-px text-xs tabular-nums text-faint" :datetime="i.createdAt" :title="fullDate(i.createdAt)">{{ timeAgo(i.createdAt) }}</time>
    </li>
  </ol>
  <p v-else class="py-2 text-sm text-faint">{{ $t("activity.feed.empty") }}</p>
  <TextButton v-if="!expanded && runs.length > limit" class="mt-1" @click="expanded = true">{{ $t("activity.feed.showMore", { count: runs.length - limit }) }}</TextButton>
</template>
