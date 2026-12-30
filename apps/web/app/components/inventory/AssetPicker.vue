<script setup lang="ts">
import { TextField } from "@flawtrail/ui";
import type { AssetType } from "@flawtrail/core/inventory";

// Find an asset of a customer by typing a part of its address or name, and choose it.
const props = defineProps<{ customer: string; /** Only these kinds. */ types?: readonly AssetType[]; except?: string[] }>();
const emit = defineEmits<{ pick: [asset: AssetRow] }>();
const query = ref("");
const results = ref<AssetRow[]>([]);
const active = ref(0);
const searching = ref(false);
const failed = ref(false);
const listId = useId();
let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;
const SHOWN = 8;
watch(query, (q) => {
  clearTimeout(timer);
  const mine = ++asked;
  if (q.trim().length < 2) {
    results.value = [];
    searching.value = false;
    return;
  }
  searching.value = true;
  timer = setTimeout(async () => {
    const found = await api<{ items: AssetRow[] }>("/api/inventory/assets", { quiet: true, query: { customer: props.customer, q: q.trim(), state: "any", type: props.types?.join(",") || undefined, sort: "address", per: SHOWN + 4 } }).catch(() => null);
    if (mine !== asked) return;
    failed.value = !found;
    results.value = (found?.items ?? []).filter((a) => !props.except?.includes(a.id)).slice(0, SHOWN);
    active.value = 0;
    searching.value = false;
  }, 180);
});
onBeforeUnmount(() => clearTimeout(timer));
function pick(a: AssetRow) {
  emit("pick", a);
  query.value = "";
}
function onKey(e: KeyboardEvent) {
  if (!results.value.length) return;
  const n = results.value.length;
  if (e.key === "ArrowDown") active.value = (active.value + 1) % n;
  else if (e.key === "ArrowUp") active.value = (active.value + n - 1) % n;
  else if (e.key === "Enter") pick(results.value[active.value]!);
  else if (e.key === "Escape") query.value = "";
  else return;
  e.preventDefault();
  e.stopPropagation();
}
</script>

<template>
  <!-- What it finds pushes down what comes after: it is used in dialogs, which would cut off a list on top. -->
  <div @keydown="onKey">
    <TextField v-model="query" icon="search" :placeholder="$t('inventory.picker.placeholder')" :aria-label="$t('inventory.picker.label')" :choices="results.length ? { list: listId, active: `${listId}-${active}` } : {}" autocomplete="off" autofocus />
    <ul v-if="results.length" :id="listId" class="mt-1 rounded-md border border-line bg-panel p-1" role="listbox" :aria-label="$t('inventory.picker.label')">
      <li v-for="(a, i) in results" :id="`${listId}-${i}`" :key="a.id" role="option" :aria-selected="i === active" class="sk-item" @mouseenter="active = i" @click="pick(a)"><AssetName :asset="a" /></li>
    </ul>
    <p v-else-if="query.trim().length >= 2 && !searching" role="status" class="mt-1 text-xs text-muted">{{ failed ? $t("inventory.picker.failed") : $t("inventory.picker.none", { q: query.trim() }) }}</p>
  </div>
</template>
