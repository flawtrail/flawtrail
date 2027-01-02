<script setup lang="ts">
import { Button, EmptyState, LoadingText, Switch } from "@flawtrail/ui";

// The changes of a part of the inventory, as far back as they are kept.
const props = defineProps<{ query: Record<string, string | undefined> }>();
const all = ref(false);
type Item = ChangeOnPage & { asset?: { id: string; type: string; key: string; hostname: string }; then?: string };
interface Page { items: Item[]; next: string | null }
const url = "/api/inventory/changes";
const query = computed(() => ({ ...props.query, ...(all.value && { all: "1" }) }));
const { data, error, refresh, pending } = canFail(await useFetch<Page>(url, { query, key: `changes ${JSON.stringify(props.query)}` }));
const older = ref<Item[]>([]);
const next = ref<string | null>(null);
watch(data, (d) => ((older.value = []), (next.value = d?.next ?? null)), { immediate: true });
const items = computed(() => [...(data.value?.items ?? []), ...older.value]);
const busy = ref(false);
async function more() {
  busy.value = true;
  const first = data.value;
  try {
    const page = await api<Page>(url, { query: { ...query.value, before: next.value }, errorTitle: $t("inventory.list.failed") });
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
</script>

<template>
  <div>
    <div class="mb-4 flex"><Switch v-model="all" :label="$t('inventory.changes.all')" /></div>
    <LoadFailed v-if="error" :title="$t('inventory.list.failed')" :again="refresh" />
    <LoadingText v-else-if="pending && !data">{{ $t("app.filter.loading") }}</LoadingText>
    <EmptyState v-else-if="!items.length" icon="history" :title="$t('inventory.changes.none')" :description="$t('inventory.changes.noneHelp')" />
    <template v-else>
      <InventoryChanges :items="items" />
      <Button v-if="next" class="mt-4" size="sm" :loading="busy" @click="more">{{ $t("inventory.changes.more") }}</Button>
    </template>
  </div>
</template>
