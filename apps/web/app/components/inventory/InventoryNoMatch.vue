<script setup lang="ts">
import { Button, EmptyState } from "@flawtrail/ui";
import type { FacetValue } from "~~/server/utils/inventory/facets";

// Nothing in the list fits. The search looks at names and addresses, so somebody who wrote "nginx" gets the filter that
// finds it one press away.
const props = defineProps<{ query: ListQuery; filters: ListFilter[]; within: Record<string, unknown> }>();
const emit = defineEmits<{ change: [q: ListQuery] }>();

const meant = shallowRef<{ key: string; text: string; count: number; to: ListQuery }[]>([]);
let asked = 0;
watch(() => props.query.q, async (said) => {
  const mine = ++asked;
  meant.value = [];
  if (!said || said.length < 2 || said.includes(":")) return;
  const got = await api<{ items: ({ filter: string } & FacetValue)[] }>("/api/inventory/suggest", { query: { ...props.within, q: undefined, like: said }, quiet: true }).catch(() => ({ items: [] }));
  if (mine !== asked) return;
  meant.value = got.items.flatMap((v) => {
    const f = props.filters.find((x) => x.key === v.filter);
    return f ? [{ key: `${f.key}:${v.value}`, text: `${f.label} ${$t("app.filter.is")} ${valueText(f, v.value, { [v.value]: v.label })}`, count: v.count, to: { ...choose(props.query, f.key, [...chosenIn(props.query, f.key), v.value]), q: undefined } }] : [];
  });
}, { immediate: import.meta.client });
</script>

<template>
  <EmptyState icon="search" :title="$t('inventory.list.noMatch')" :description="$t(meant.length ? 'inventory.search.meant' : 'inventory.list.noMatchHelp')">
    <div class="flex flex-wrap justify-center gap-2">
      <Button v-for="m in meant" :key="m.key" @click="emit('change', m.to)">{{ m.text }}<span class="ml-1 font-normal text-muted tabular-nums">{{ formatNumber(m.count) }}</span></Button>
      <Button :variant="meant.length ? 'ghost' : 'secondary'" @click="emit('change', Object.fromEntries(FILTERS.map((k) => [k, undefined])))">{{ $t("inventory.list.clear") }}</Button>
    </div>
  </EmptyState>
</template>
