<script setup lang="ts">
import { Button, TextButton, Icon, Menu, Notice, Tag, type MenuEntry } from "@flawtrail/ui";

// One source as this inventory knows it: what it may do, how it goes, and what it sent last.
const props = defineProps<{ source: SourceOnPage; customer: string; manage: boolean; busy: boolean }>();
const emit = defineEmits<{ state: [to: "active" | "paused" | "disconnected"]; retry: []; all: [] }>();
const s = computed(() => props.source);
const ICONS: Record<string, string> = { agent: "bot", import: "file-input", plugin: "plug", finding: "shield-alert", engagement: "layers" };
const reach = computed(() => {
  const { all, names, more } = s.value.reach;
  if (all) return $t("inventory.sources.reach.all");
  const said = names.map((c) => c.name || $t("inventory.side.own"));
  const shown = said.length > 3 ? said.slice(0, 2) : said;
  const rest = said.length - shown.length + more;
  return [...shown, ...(rest ? [$t("inventory.sources.reach.more", { count: rest })] : [])].join(", ") || $t("inventory.sources.reach.none");
});
/** Findings and engagements have their rules somewhere else. */
const isGiver = computed(() => s.value.kind === "finding" || s.value.kind === "engagement");
const rulesAt = computed(() => (isGiver.value ? "/settings/inventory?tab=enrichment" : `/settings/inventory?tab=sources&source=${s.value.id}`));
/** Its key, how many lookups and so on. */
const { can } = useMe();
const pluginAt = computed(() => (s.value.plugin && can("plugins.manage") ? `/settings/plugins/${s.value.plugin}` : ""));
const nameOf = (f: { key: string; label: string }) => f.label || sourceFieldName(f.key);
const may = computed(() => {
  const m = s.value.may;
  const all = [...(["creates", "sees", "exposure", "tags"] as const).map((k) => ({ mode: m[k], label: $t(`inventory.settings.sources.short.${k}`) })), ...m.fields.map((f) => ({ mode: f.mode, label: nameOf(f) })), { mode: m.others, label: $t(m.fields.length ? "inventory.sources.may.otherFields" : "inventory.settings.sources.short.others") }];
  const said = (["auto", "review", "never"] as const).map((mode) => ({ label: $t(`inventory.sources.may.${mode}`), list: all.filter((x) => x.mode === mode).map((x) => x.label) }));
  return [...said, { label: $t("inventory.sources.may.leads"), list: m.leads.map(nameOf) }].filter((x) => x.list.length);
});
function everyText(minutes: number): string {
  if (minutes % 1440 === 0) return $t("inventory.sources.every.day", { count: minutes / 1440 });
  return minutes % 60 === 0 ? $t("inventory.sources.every.hour", { count: minutes / 60 }) : $t("inventory.sources.every.minute", { count: minutes });
}
const next = computed(() => {
  if (!s.value.nextAt) return "";
  if (Date.parse(s.value.nextAt) <= clock().now) return $t("inventory.sources.soon");
  return daysFrom(s.value.nextAt) === 0 ? formatTime(s.value.nextAt) : `${formatDate(s.value.nextAt)}, ${formatTime(s.value.nextAt)}`;
});
const menu = computed<MenuEntry[]>(() => [
  { label: $t("inventory.sources.rules"), icon: "sliders-horizontal", onSelect: () => void navigateTo(rulesAt.value) },
  ...(pluginAt.value ? [{ label: $t("inventory.sources.plugin"), icon: "settings", onSelect: () => void navigateTo(pluginAt.value) }] : []),
  ...(isGiver.value ? [] : [
    s.value.state === "active" ? { label: $t("inventory.sources.pause"), icon: "circle-pause", onSelect: () => emit("state", "paused") } : { label: $t(s.value.state === "paused" ? "inventory.sources.resume" : "inventory.sources.connect"), icon: "play", onSelect: () => emit("state", "active") },
    ...(s.value.state === "disconnected" ? [] : [{ label: $t("inventory.sources.disconnect"), icon: "circle-slash", danger: true, onSelect: () => emit("state", "disconnected") }]),
  ]),
]);
</script>

<template>
  <!-- Two can have the same name, so it isn't a landmark. -->
  <div role="group" class="min-w-0 rounded-lg border border-line bg-panel" :aria-label="s.name" :data-source="s.id">
    <header class="flex items-start gap-3 px-4 pt-4 pb-3 sm:px-5">
      <Icon :name="ICONS[s.kind] ?? 'plug'" :size="17" class="mt-1 shrink-0 text-muted" />
      <div class="min-w-0 flex-1">
        <h2 class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-md font-semibold text-ink"><span class="min-w-0 [overflow-wrap:anywhere]">{{ s.name }}</span><Tag v-if="s.state !== 'active'">{{ $t(`inventory.sources.state.${s.state}`) }}</Tag></h2>
        <p class="mt-0.5 flex flex-wrap gap-x-4 text-sm text-muted"><span>{{ sourceLabel(s) }}</span><span class="min-w-0 [overflow-wrap:anywhere]">{{ reach }}</span></p>
      </div>
      <Menu v-if="manage" :items="menu" placement="bottom-end"><Button size="sm" variant="ghost" square icon="ellipsis" :loading="busy" :aria-label="$t('inventory.sources.more', { name: s.name })" /></Menu>
    </header>

    <div v-if="s.problem" class="px-4 pb-3 sm:px-5">
      <Notice tone="danger" icon="circle-alert">
        <p class="font-medium">{{ $t("inventory.sources.problem") }}</p>
        <p class="[overflow-wrap:anywhere]">{{ s.problem }}</p>
        <Button v-if="s.retry" size="sm" icon="rotate-ccw" class="mt-2" :loading="busy" @click="emit('retry')">{{ $t("inventory.sources.retry") }}</Button>
      </Notice>
    </div>

    <dl class="flex flex-wrap gap-x-8 gap-y-3 px-4 pb-4 text-sm sm:px-5 [&_dd]:text-ink [&_dt]:text-xs [&_dt]:text-muted">
      <div v-if="s.assets !== null"><dt>{{ $t("inventory.sources.assets") }}</dt><dd class="tabular-nums">{{ formatNumber(s.assets) }}</dd></div>
      <div v-if="s.stale" :title="$t('inventory.sources.staleHelp', { count: s.staleDays })"><dt>{{ $t("inventory.sources.stale") }}</dt><dd class="inline-flex items-center gap-1.5 tabular-nums"><Icon name="clock" :size="14" class="text-warning" />{{ formatNumber(s.stale) }}<span class="sr-only">{{ $t("inventory.sources.staleHelp", { count: s.staleDays }) }}</span></dd></div>
      <div v-if="s.waiting"><dt>{{ $t("inventory.sources.waiting") }}</dt><dd><NuxtLink :to="`/inventory/review?customer=${customer}&source=${s.id}`" class="sk-link tabular-nums">{{ formatNumber(s.waiting) }}</NuxtLink></dd></div>
      <div><dt>{{ $t("inventory.sources.lastGood") }}</dt><dd><time v-if="s.lastGoodAt" :datetime="s.lastGoodAt" :title="fullDate(s.lastGoodAt)">{{ timeAgo(s.lastGoodAt) }}</time><template v-else>{{ $t("inventory.sources.never") }}</template></dd></div>
      <div v-if="s.kind === 'plugin' && s.state === 'active'"><dt>{{ $t("inventory.sources.next") }}</dt><dd>{{ next || $t("inventory.sources.notPlanned") }}<span v-if="s.nextAt && s.everyMinutes" class="ml-2 text-muted">{{ everyText(s.everyMinutes) }}</span></dd></div>
    </dl>

    <div v-if="s.state !== 'disconnected' && !isGiver" class="border-t border-line px-4 py-3 sm:px-5">
      <dl class="grid gap-y-1 text-sm [--fact-label:9rem]"><InventoryFact v-for="x in may" :key="x.label" :label="x.label">{{ x.list.join(", ") }}</InventoryFact></dl>
      <p v-if="manage || pluginAt" class="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <NuxtLink v-if="manage" :to="rulesAt" class="sk-link min-h-6">{{ $t("inventory.sources.rules") }}</NuxtLink>
        <NuxtLink v-if="pluginAt" :to="pluginAt" class="sk-link min-h-6">{{ $t("inventory.sources.plugin") }}</NuxtLink>
      </p>
    </div>

    <div class="border-t border-line px-4 py-3 sm:px-5">
      <div class="flex items-baseline justify-between gap-3">
        <h3 class="text-sm font-medium text-ink">{{ $t("inventory.sources.runs") }}</h3>
        <TextButton v-if="s.runs.length > 2" class="min-h-6 text-sm text-accent-text hover:underline" :aria-label="$t('inventory.sources.allRunsOf', { name: s.name })" @click="emit('all')">{{ $t("inventory.sources.allRuns") }}</TextButton>
      </div>
      <SourceRuns v-if="s.runs.length" :runs="s.runs" />
      <p v-else class="mt-1 text-sm text-muted">{{ $t("inventory.sources.noRuns") }}</p>
    </div>
  </div>
</template>
