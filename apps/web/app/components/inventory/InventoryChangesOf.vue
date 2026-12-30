<script setup lang="ts">
import { Button, EmptyState, LoadingText, Switch } from "@flawtrail/ui";

// The changes of a part of the inventory, or of one asset, as far back as they are kept.
const props = defineProps<{ query?: Record<string, string | undefined>; asset?: string }>();
const all = ref(false);
type Item = ChangeOnPage & { asset?: { id: string; type: string; key: string; hostname: string } };
interface Page { items: Item[]; next: string | null; keeps?: { keep: "changes" | "months" | "all"; changes: number; months: number } }
const url = props.asset ? `/api/inventory/assets/${props.asset}/history` : "/api/inventory/changes";
const query = computed(() => (props.asset ? {} : { ...props.query, ...(all.value && { all: "1" }) }));
const { data, error, refresh, pending } = canFail(await useFetch<Page>(url, { query, key: `changes ${props.asset ?? JSON.stringify(props.query)}` }));
const older = ref<Item[]>([]);
const next = ref<string | null>(null);
watch(data, (d) => ((older.value = []), (next.value = d?.next ?? null)), { immediate: true });
const items = computed(() => [...(data.value?.items ?? []), ...older.value]);
const busy = ref(false);
async function more() {
  busy.value = true;
  try {
    const page = await api<Page>(url, { query: { ...query.value, before: next.value }, errorTitle: $t("inventory.list.failed") });
    older.value.push(...page.items);
    next.value = page.next;
  } catch {
    // Said already.
  } finally {
    busy.value = false;
  }
}
const keeps = computed(() => {
  const k = data.value?.keeps;
  if (!k) return "";
  return k.keep === "all" ? $t("inventory.history.keepsAll") : k.keep === "months" ? $t("inventory.history.keepsMonths", { count: k.months }) : $t("inventory.history.keepsCount", { count: k.changes });
});
</script>

<template>
  <div>
    <div v-if="!asset" class="mb-4 flex"><Switch v-model="all" :label="$t('inventory.changes.all')" /></div>
    <LoadFailed v-if="error" :title="$t('inventory.list.failed')" :again="refresh" />
    <LoadingText v-else-if="pending && !data">{{ $t("app.filter.loading") }}</LoadingText>
    <EmptyState v-else-if="!items.length" icon="history" :title="$t(asset ? 'inventory.history.none' : 'inventory.changes.none')" :description="$t('inventory.changes.noneHelp')" />
    <template v-else>
      <InventoryChanges :items="items" />
      <div class="mt-4 flex flex-wrap items-center gap-4"><Button v-if="next" size="sm" :loading="busy" @click="more">{{ $t("inventory.changes.more") }}</Button><p v-if="keeps" class="text-xs text-muted">{{ keeps }}</p></div>
    </template>
  </div>
</template>
