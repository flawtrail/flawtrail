<script setup lang="ts">
import { LoadingText, SearchField } from "@flawtrail/ui";
import type { AssetType } from "@flawtrail/core/inventory";

const props = defineProps<{ customer: string; types?: readonly AssetType[]; except?: string[] }>();
const emit = defineEmits<{ pick: [asset: AssetRow] }>();
const query = ref("");
const text = computed(() => query.value.trim());
const rows = shallowRef<AssetRow[]>([]);
const searching = ref(false);
const failed = ref(false);
const SHOWN = 8;
const items = computed(() => rows.value.filter(a => !props.except?.includes(a.id)).slice(0, SHOWN)
  .map(asset => ({ asset, id: asset.id, label: asset.name || asset.key })));

// Clear choices synchronously. The previous search must never be selectable
// while a new request is waiting for the debounce or a network response.
watch([text, () => props.customer, () => props.types?.join(",")], ([q, customer, type], _, cleanup) => {
  rows.value = [];
  failed.value = false;
  searching.value = q.length >= 2;
  if (!searching.value) return;
  const request = new AbortController();
  const timer = setTimeout(async () => {
    try {
      const result = await api<{ items: AssetRow[] }>("/api/inventory/assets", {
        quiet: true, signal: request.signal, query: { customer, q, state: "any", type: type || undefined, sort: "address", per: SHOWN + 4 },
      });
      if (!request.signal.aborted) rows.value = result.items;
    } catch {
      if (!request.signal.aborted) failed.value = true;
    } finally {
      if (!request.signal.aborted) searching.value = false;
    }
  }, 180);
  cleanup(() => { clearTimeout(timer); request.abort(); });
}, { flush: "sync" });
function pick(id: string) {
  const item = items.value.find(i => i.id === id);
  if (!item || searching.value) return;
  emit("pick", item.asset);
  query.value = "";
}
</script>

<template>
  <div>
    <SearchField v-model="query" inline autofocus :items="items" :placeholder="$t('inventory.picker.placeholder')" :label="$t('inventory.picker.label')" @take="pick($event.id)">
      <template #item="{ item }"><AssetName :asset="item.asset" /></template>
    </SearchField>
    <LoadingText v-if="searching" class="mt-1">{{ $t("app.filter.loading") }}</LoadingText>
    <p v-else-if="text.length >= 2 && !items.length" role="status" class="mt-1 text-xs text-muted">{{ failed ? $t("inventory.picker.failed") : $t("inventory.picker.none", { q: text }) }}</p>
  </div>
</template>
