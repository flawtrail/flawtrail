<script setup lang="ts">
import { Button, EmptyState, Icon, LoadingText } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// Everything that changed on an asset, as far back as it is kept: by what changed and who said so. What was merged into it
// brought its own history along, and can be taken out again.
const props = defineProps<{ asset: AssetDetail }>();
const emit = defineEmits<{ changed: [] }>();
type Page = InternalApi["/api/inventory/assets/:id/history"]["get"];
const what = ref<string[]>([]);
const source = ref<string[]>([]);
const url = `/api/inventory/assets/${props.asset.id}/history`;
const query = computed(() => ({ ...(what.value.length && { what: what.value.join(",") }), ...(source.value.length && { source: source.value.join(",") }) }));
const { data, error, refresh, pending } = canFail(await useFetch<Page>(url, { query, key: `history ${props.asset.id}` }));
const older = ref<Page["items"]>([]);
const next = ref<string | null>(null);
watch(data, (d) => ((older.value = []), (next.value = d?.next ?? null)), { immediate: true });
const items = computed(() => [...(data.value?.items ?? []), ...older.value]);
const narrowed = computed(() => what.value.length > 0 || source.value.length > 0);
const busy = ref(false);
async function more() {
  busy.value = true;
  const first = data.value;
  try {
    const page = await api<Page>(url, { query: { ...query.value, before: next.value }, errorTitle: $t("inventory.history.failed") });
    // Somebody chose something else meanwhile.
    if (data.value !== first) return;
    older.value.push(...page.items);
    next.value = page.next;
  } catch {
    // Said already.
  } finally {
    busy.value = false;
  }
}
// Fields are looked for by name, not all of them at once.
const kinds = computed(() => [
  ...(data.value?.facets?.groups ?? []).flatMap(({ value, count }) => (value === "fields" ? [] : [{ value: value as string, label: $t(`inventory.history.groups.${value}`), count }])),
  ...(data.value?.facets?.fields ?? []).map((f) => ({ value: `field:${f.key}`, label: factName(f.key, f.label), count: f.count })),
]);
const sources = computed(() => (data.value?.facets?.sources ?? []).map((s) => ({ value: s.id, label: s.name, count: s.count })));
const keeps = computed(() => {
  const k = data.value?.keeps;
  if (!k) return "";
  return k.keep === "all" ? $t("inventory.history.keepsAll") : k.keep === "months" ? $t("inventory.history.keepsMonths", { count: k.months }) : $t("inventory.history.keepsCount", { count: k.changes });
});
const undoing = ref<{ id: string; key: string } | null>(null);
const asking = ref(false);
async function changed() {
  emit("changed");
  await refresh();
}
</script>

<template>
  <div>
    <LoadFailed v-if="error" :title="$t('inventory.history.failed')" :again="refresh" />
    <LoadingText v-else-if="!data">{{ $t("app.filter.loading") }}</LoadingText>
    <template v-else>
      <section v-if="data.merges.length" class="mb-6">
        <h2 class="pb-2 text-xs font-semibold text-muted">{{ $t("inventory.merge.merged") }}</h2>
        <ul class="sk-card divide-y divide-line">
          <li v-for="m in data.merges" :key="m.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-sm">
            <Icon name="git-merge" :size="15" class="shrink-0 text-muted" />
            <span class="min-w-0 flex-1"><span class="font-mono text-[0.8125rem] font-medium text-ink [overflow-wrap:anywhere]">{{ m.key }}</span><span v-if="m.name && m.name !== m.key" class="ml-2 text-muted">{{ m.name }}</span><span class="block text-xs text-muted">{{ [m.by, fullDate(m.at)].filter(Boolean).join(", ") }}</span></span>
            <Button v-if="asset.may.review" size="xs" icon="undo-2" :aria-label="`${$t('inventory.merge.undo')}: ${m.key}`" @click="((undoing = m), (asking = true))">{{ $t("inventory.merge.undo") }}</Button>
          </li>
        </ul>
      </section>
      <div v-if="kinds.length > 1 || sources.length > 1 || narrowed" class="mb-4 flex flex-wrap items-center gap-2">
        <FilterChip v-model="what" :label="$t('inventory.history.what')" :options="kinds" />
        <FilterChip v-if="sources.length > 1 || source.length" v-model="source" :label="$t('inventory.review.source')" :options="sources" />
        <Button v-if="narrowed" size="xs" variant="ghost" class="max-sm:min-h-9" @click="((what = []), (source = []))">{{ $t("inventory.list.clear") }}</Button>
      </div>
      <EmptyState v-if="!items.length" icon="history" :title="$t(narrowed ? 'inventory.history.noMatch' : 'inventory.history.none')" :description="narrowed ? undefined : $t('inventory.changes.noneHelp')" />
      <template v-else>
        <InventoryChanges :items="items" :asset="asset" :class="pending && 'opacity-60'" @changed="changed" />
        <div class="mt-4 flex flex-wrap items-center gap-4"><Button v-if="next" size="sm" :loading="busy" @click="more">{{ $t("inventory.changes.more") }}</Button><p v-if="keeps" class="text-xs text-muted">{{ keeps }}</p></div>
      </template>
    </template>
    <UndoMerge v-model:open="asking" :merge="undoing" @done="changed" />
  </div>
</template>
