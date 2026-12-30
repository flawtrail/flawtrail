<script setup lang="ts">
import { Icon, Spinner } from "@flawtrail/ui";

// The runs of a source, newest first. A row opens to what it did.
const props = defineProps<{ runs: RunOnPage[]; /** Whose inventory it was sent to, where it isn't the same for all. */ whose?: boolean; /** One that is open from the start. */ first?: string }>();
const opened = ref<string[]>(props.first ? [props.first] : []);
const flip = (id: string) => (opened.value = opened.value.includes(id) ? opened.value.filter((x) => x !== id) : [...opened.value, id]);
const COUNTS = ["created", "enriched", "review", "rejected"] as const;
function sum(r: RunOnPage): string {
  if (!r.counts) return $t(`inventory.sources.run.${r.state === "failed" ? "failed" : "done"}`);
  const said = COUNTS.filter((k) => r.counts![k]).map((k) => $t(`inventory.sources.run.${k}`, { count: r.counts![k] }));
  return said.join(", ") || (r.counts.unchanged ? $t("inventory.sources.run.unchanged", { count: r.counts.unchanged }) : $t("inventory.sources.run.nothing"));
}
const going = (r: RunOnPage) => r.state === "running" || r.state === "queued";
const share = (r: RunOnPage) => Math.min(100, Math.round((r.done / Math.max(1, r.total)) * 100));
</script>

<template>
  <ul class="divide-y divide-line">
    <li v-for="r in runs" :key="r.id" :data-run="r.id">
      <button type="button" class="flex w-full items-start gap-3 py-2.5 text-left text-sm hover:bg-hover" :aria-expanded="opened.includes(r.id)" @click="flip(r.id)">
        <Icon name="chevron-right" :size="14" :class="['mt-1 shrink-0 text-muted transition-transform', opened.includes(r.id) && 'rotate-90']" />
        <span class="grid min-w-0 flex-1 gap-x-4 gap-y-0.5 @min-[44rem]/page:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,1.2fr)]">
          <time :datetime="r.createdAt" :title="fullDate(r.createdAt)" class="text-ink">{{ timeAgo(r.createdAt) }}</time>
          <span class="min-w-0 truncate text-ink-2" :title="r.fileName">{{ [whose ? r.customer.name || $t("inventory.side.own") : "", r.fileName, r.by ? $t("inventory.sources.run.by", { name: r.by }) : ""].filter(Boolean).join(", ") }}</span>
          <span v-if="going(r)" class="flex min-w-0 items-center gap-2 text-ink-2" role="status">
            <Spinner :size="13" /><span class="tabular-nums">{{ r.state === "queued" ? $t("inventory.sources.run.queued") : r.total ? $t("inventory.sources.run.running", { done: formatNumber(r.done), total: formatNumber(r.total) }) : $t("inventory.sources.run.starting") }}</span>
            <span v-if="r.total" class="h-1 max-w-32 flex-1 overflow-hidden rounded-full bg-sunken" aria-hidden="true"><span class="block h-full rounded-full bg-accent" :style="{ width: `${share(r)}%` }" /></span>
          </span>
          <span v-else class="min-w-0 [overflow-wrap:anywhere]">
            <span v-if="r.state === 'failed' || r.state === 'stopped'" :class="['mr-2 inline-flex items-center gap-1.5 font-medium', r.state === 'failed' ? 'text-danger' : 'text-warning']"><Icon name="circle-alert" :size="14" />{{ $t(`inventory.sources.run.${r.state}`) }}</span>
            <span v-if="r.state === 'done' || (r.counts && r.done)" class="text-ink-2 tabular-nums">{{ sum(r) }}</span>
          </span>
        </span>
      </button>
      <div v-if="opened.includes(r.id)" class="pt-1 pb-4 pl-[1.625rem]"><RunDetails :run="r" /></div>
    </li>
  </ul>
</template>
