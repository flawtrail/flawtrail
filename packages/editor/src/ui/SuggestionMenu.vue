<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { Icon, Kbd } from "@flawtrail/ui";
import type { InsertItem } from "../blocks";

const props = defineProps<{ items: InsertItem[]; query: string; title?: string; command: (item: InsertItem) => void }>();

const active = ref(0);
const list = ref<HTMLElement | null>(null);

// Group headers only when browsing (no query): a ranked search reads best flat.
const rows = computed(() => {
  const out: ({ kind: "group"; label: string } | { kind: "item"; item: InsertItem; index: number })[] = [];
  let last = "";
  props.items.forEach((item, index) => {
    if (!props.query && item.group !== last) {
      out.push({ kind: "group", label: item.group });
      last = item.group;
    }
    out.push({ kind: "item", item, index });
  });
  return out;
});

watch(
  () => props.items,
  () => (active.value = 0),
);

function scrollIntoView() {
  void nextTick(() => list.value?.querySelector<HTMLElement>(`[data-index="${active.value}"]`)?.scrollIntoView({ block: "nearest" }));
}

function choose(i: number) {
  const item = props.items[i];
  if (item) props.command(item);
}

function onKeyDown(e: KeyboardEvent): boolean {
  const n = props.items.length;
  if (!n) return false;
  if (e.key === "ArrowDown") {
    active.value = (active.value + 1) % n;
    scrollIntoView();
    return true;
  }
  if (e.key === "ArrowUp") {
    active.value = (active.value - 1 + n) % n;
    scrollIntoView();
    return true;
  }
  if (e.key === "Enter" || e.key === "Tab") {
    choose(active.value);
    return true;
  }
  return false;
}

defineExpose({ onKeyDown });
</script>

<template>
  <div class="sk-ed-suggest" role="listbox" :aria-label="title ?? 'Insert'">
    <div v-if="title" class="sk-ed-suggest-title">
      <span>{{ title }}</span>
      <span v-if="query" class="sk-ed-suggest-query">{{ query }}</span>
    </div>
    <div ref="list" class="sk-ed-suggest-list">
      <template v-for="(row, ri) in rows" :key="ri">
        <div v-if="row.kind === 'group'" class="sk-ed-suggest-group">{{ row.label }}</div>
        <button
          v-else
          type="button"
          role="option"
          class="sk-ed-suggest-item"
          :data-index="row.index"
          :aria-selected="row.index === active"
          @mousedown.prevent="choose(row.index)"
          @mousemove="active = row.index"
        >
          <span class="sk-ed-suggest-icon"><Icon :name="row.item.icon" :size="15" /></span>
          <span class="min-w-0 flex-1">
            <span class="sk-ed-suggest-label">{{ row.item.title }}</span>
            <span v-if="row.item.description" class="sk-ed-suggest-desc">{{ row.item.description }}</span>
          </span>
          <Kbd v-if="row.item.shortcut" :shortcut="row.item.shortcut" />
        </button>
      </template>
      <p v-if="!items.length" class="sk-ed-suggest-empty">Nothing matches “{{ query }}”</p>
    </div>
  </div>
</template>
