<script setup lang="ts">
import { fileSize } from "@flawtrail/core";
import { Badge, Button, Icon, Tooltip } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";
import type { FunctionalComponent } from "vue";

// What Flawtrail keeps, by how much space it takes up, how full the disk is, and what gives some of it back.
type Use = InternalApi["/api/storage"]["get"];
type Part = Use["parts"][number];
const props = defineProps<{ use: Use }>();
/** One that has more in it is pressed to see that. */
const Row: FunctionalComponent<{ opens: boolean }> = (p, { slots }) => h(p.opens ? "button" : "div", slots.default?.());
Row.props = ["opens"];

const ICONS: Record<Part["key"], string> = { evidence: "image", inventory: "network", backups: "archive", reports: "file-text", work: "shield-alert", extras: "blocks" };
const total = computed(() => props.use.parts.reduce((sum, p) => sum + p.size, 0));
const shown = computed(() => props.use.parts.filter((p) => p.size > 0));
const name = (p: Part) => $t(`settings.storage.parts.${p.key}`);
const share = (p: Part) => formatNumber(p.size / total.value, { style: "percent", maximumFractionDigits: p.size / total.value < 0.01 ? 1 : 0 });
const colour = (p: Part) => ({ background: `var(--use-${p.key})` });

const about = computed<Record<Part["key"], string>>(() => {
  const { pictures, files, assets, backups, reports, themes, plugins } = props.use.counts;
  return {
    evidence: $t("settings.storage.about.evidence", { pictures: $t("settings.storage.count.screenshots", { count: pictures }), files: $t("settings.storage.count.files", { count: files }) }),
    inventory: $t("inventory.list.assets", { count: assets }),
    backups: backups === null ? $t("settings.storage.about.backupsLater") : backups ? $t("settings.storage.count.backups", { count: backups }) : $t("settings.storage.about.noBackups"),
    reports: $t("settings.storage.count.reports", { count: reports }),
    work: $t("settings.storage.about.work"),
    extras: $t("settings.storage.about.extras", { themes: $t("settings.storage.count.themes", { count: themes }), plugins: $t("settings.storage.count.plugins", { count: plugins }) }),
  };
});
/** PostgreSQL only knows about how many rows a large table has. */
const roughly = (n: number) => (n < 10_000 ? formatNumber(n) : formatNumber(n, { notation: "compact", compactDisplay: "long", maximumFractionDigits: 1 }));
const inside = (i: Part["inside"][number]) => (i.key === "history" && i.count ? $t("settings.storage.inside.historyOf", { n: roughly(i.count) }) : $t(`settings.storage.inside.${i.key}`));

const open = ref<Part["key"] | null>(null);
const full = computed(() => (props.use.disk ? 1 - props.use.disk.free / props.use.disk.total : 0));
/** A tenth of a very large disk is still plenty. */
const almostFull = computed(() => full.value >= 0.9 && props.use.disk!.free < Math.max(20 * 1024 ** 3, total.value));

const tips = computed(() =>
  props.use.tips.map((t) => {
    const size = fileSize(t.size);
    if (t.key === "backups") return { ...t, about: $t("settings.storage.tips.backups.about", { count: t.count, size, days: $t("settings.storage.count.days", { count: t.days }), weeks: $t("settings.storage.count.weeks", { count: t.weeks }) }), to: "/settings/backups", go: $t("settings.storage.tips.backups.go") };
    if (t.key === "originals") return { ...t, about: $t("settings.storage.tips.originals.about", { count: t.count, size }), to: "/settings/inventory?tab=images", go: $t("settings.storage.tips.inventoryGo") };
    return { ...t, about: $t(`settings.storage.tips.${t.key}.about`, { n: roughly(t.count), size }), to: "/settings/inventory?tab=access", go: $t("settings.storage.tips.inventoryGo") };
  }),
);
</script>

<template>
  <section class="use sk-card mb-5 overflow-hidden" aria-labelledby="storage">
    <div class="p-5 sm:p-6">
      <header class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="storage" class="sk-card-title">{{ $t("settings.storage.title") }}</h2>
        <p class="text-sm text-muted tabular-nums"><span class="font-semibold text-ink">{{ fileSize(total) }}</span> {{ $t("settings.storage.used") }}</p>
      </header>
      <!-- The list below says the same in words and numbers. -->
      <div class="mt-4 flex h-8 gap-[2px] overflow-hidden rounded-md bg-sunken" aria-hidden="true">
        <Tooltip v-for="p in shown" :key="p.key" :content="`${name(p)}: ${fileSize(p.size)}, ${share(p)}`" placement="top" :open-delay="100">
          <span class="h-full min-w-[3px]" :style="{ ...colour(p), flexGrow: p.size / total, flexBasis: 0 }" />
        </Tooltip>
      </div>
      <ul class="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-2" aria-hidden="true">
        <li v-for="p in shown" :key="p.key" class="flex items-center gap-1.5"><span class="size-2 rounded-full" :style="colour(p)" />{{ name(p) }}</li>
      </ul>
      <div v-if="use.disk" class="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4 text-sm">
        <span class="flex items-center gap-2 text-ink-2"><Icon name="hard-drive" :size="15" class="text-muted" />{{ $t("settings.storage.disk") }}</span>
        <Badge v-if="almostFull" tone="warning">{{ $t("settings.storage.almostFull") }}</Badge>
        <span class="h-1.5 min-w-32 flex-1 overflow-hidden rounded-full bg-sunken max-sm:order-last max-sm:basis-full" aria-hidden="true"><span :class="['block h-full rounded-full', almostFull ? 'bg-warning' : 'bg-muted']" :style="{ width: `${full * 100}%` }" /></span>
        <span class="text-muted tabular-nums max-sm:ml-auto"><span class="font-medium text-ink">{{ $t("settings.storage.free", { size: fileSize(use.disk.free) }) }}</span> {{ $t("settings.storage.ofDisk", { size: fileSize(use.disk.total) }) }}</span>
      </div>
    </div>
    <ul class="border-t border-line">
      <li v-for="p in use.parts" :key="p.key" class="border-b border-line last:border-0">
        <Row
          v-bind="p.inside.length ? { opens: true, type: 'button', 'aria-expanded': open === p.key } : { opens: false }"
          :class="['flex w-full items-center gap-4 px-5 py-3 text-left sm:px-6', p.inside.length && '-outline-offset-2 hover:bg-hover']"
          @click="p.inside.length && (open = open === p.key ? null : p.key)"
        >
          <span class="h-8 w-1 shrink-0 rounded-full" :style="colour(p)" />
          <Icon :name="ICONS[p.key]" :size="17" class="shrink-0 text-muted" />
          <span class="min-w-0 flex-1"><span class="block text-sm font-medium text-ink">{{ name(p) }}</span><span class="block text-xs text-muted">{{ about[p.key] }}</span></span>
          <span class="shrink-0 text-sm text-ink tabular-nums">{{ p.key === "backups" && use.counts.backups === null ? "" : fileSize(p.size) }}</span>
          <Icon :name="open === p.key ? 'chevron-down' : 'chevron-right'" :size="15" :class="['shrink-0 text-muted', !p.inside.length && 'invisible']" />
        </Row>
        <dl v-if="open === p.key" class="border-t border-line bg-sunken/50 px-5 py-2 text-[0.8125rem] sm:px-6">
          <div v-for="i in p.inside" :key="i.key" class="flex items-center gap-4 py-1.5 pl-[3.3125rem]">
            <dt class="min-w-0 flex-1 text-ink-2">{{ inside(i) }}</dt>
            <dd class="text-ink-2 tabular-nums">{{ fileSize(i.size) }}</dd>
            <span class="w-[15px] shrink-0" />
          </div>
        </dl>
      </li>
    </ul>
  </section>
  <section v-if="tips.length" class="sk-card mb-5" aria-labelledby="storage-tips">
    <h2 id="storage-tips" class="sk-card-title px-5 pt-5 sm:px-6">{{ $t("settings.storage.tips.title") }}</h2>
    <ul class="mt-2">
      <li v-for="t in tips" :key="t.key" class="flex items-center gap-x-6 gap-y-2.5 border-t border-line px-5 py-3.5 first:border-0 max-sm:flex-col max-sm:items-start sm:px-6">
        <div class="min-w-0 flex-1">
          <h3 class="text-sm font-medium text-ink">{{ $t(`settings.storage.tips.${t.key}.title`) }}</h3>
          <p class="text-xs text-muted">{{ t.about }}</p>
        </div>
        <Button size="sm" class="shrink-0" :to="t.to">{{ t.go }}</Button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* Told apart by people who see colours differently, on both backgrounds. The order is part of that. */
.use {
  --use-evidence: #257de0;
  --use-inventory: #f47230;
  --use-backups: #00b894;
  --use-reports: #f2a600;
  --use-work: #ee7fac;
  --use-extras: #008a17;
}
:global(.dark .use) {
  --use-evidence: #338ced;
  --use-inventory: #e76624;
  --use-backups: #00a888;
  --use-reports: #d28e05;
  --use-work: #e24d8b;
  --use-extras: #0aac23;
}
</style>
