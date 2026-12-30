<script setup lang="ts">
import type { FacetPage } from "~~/server/utils/inventory/facets";

// One filter of a list of assets. Which values there are, and how many have each, is asked for when it is opened: in a
// large inventory that is a look through all of it.
const props = defineProps<{ filter: ListFilter; /** Customer, place and the other filters. */ within: Record<string, unknown>; called: Record<string, string> }>();
const model = defineModel<string[]>({ required: true });
const open = defineModel<boolean>("open", { default: false });

const page = shallowRef<FacetPage | null>(null);
const pending = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;
async function load(like = "") {
  const mine = ++asked;
  pending.value = true;
  const got = await api<FacetPage>("/api/inventory/facets", { query: { ...props.within, of: props.filter.key, like } }).catch(() => null);
  if (mine !== asked) return;
  pending.value = false;
  if (got) page.value = got;
}
watch(open, (on) => {
  if (on && props.filter.from === "counted") void load();
}, { immediate: true });
function search(text: string) {
  if (props.filter.from !== "counted") return;
  clearTimeout(timer);
  timer = setTimeout(() => load(text), 200);
}

const options = computed<FilterOption[]>(() => {
  const own = props.filter.options ?? [];
  const items = page.value?.items ?? [];
  const known = own.map((o) => ({ ...o, count: items.find((i) => i.value === o.value)?.count }));
  return [...known, ...items.filter((i) => !own.some((o) => o.value === i.value)).map((i) => ({ value: i.value, label: valueText(props.filter, i.value, { [i.value]: i.label }), count: i.count }))];
});
</script>

<template>
  <FilterChip
    v-model="model" v-model:open="open" :label="filter.label" :options="options" :pending="pending && !page" :more="page?.more" :negatable="!filter.single" :single="filter.single" :free="filter.free" :hint="filter.free ? filter.hint : undefined"
    :called="(v) => valueText(filter, v, called)" @search="search"
  />
</template>
