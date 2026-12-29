<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch, watchEffect } from "vue";
import { Icon, Kbd } from "@flawtrail/ui";
import type { InsertItem } from "../blocks";

const props = defineProps<{ field?: HTMLElement; items: InsertItem[]; query: string; title?: string; command: (item: InsertItem) => void }>();

const active = ref(0);
const list = ref<HTMLElement | null>(null);

// Group headers only when browsing (no query): a ranked search reads best flat.
const groups = computed(() => {
  const out: { label: string; items: { item: InsertItem; index: number }[] }[] = [];
  props.items.forEach((item, index) => {
    const label = props.query ? "" : item.group;
    if (out.at(-1)?.label !== label) out.push({ label, items: [] });
    out.at(-1)!.items.push({ item, index });
  });
  return out;
});

watch(
  () => props.items,
  () => (active.value = 0),
);

// The cursor stays in the text, so the text says which one is chosen.
const id = useId();
const SAYS = ["aria-autocomplete", "aria-controls", "aria-activedescendant"];
watchEffect(() => {
  if (!props.field) return;
  if (!props.items.length) return SAYS.forEach((name) => props.field!.removeAttribute(name));
  props.field.setAttribute("aria-autocomplete", "list");
  props.field.setAttribute("aria-controls", id);
  props.field.setAttribute("aria-activedescendant", `${id}-${active.value}`);
});
onBeforeUnmount(() => SAYS.forEach((name) => props.field?.removeAttribute(name)));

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
  <div class="sk-ed-suggest">
    <div v-if="title" class="sk-ed-suggest-title">
      <span>{{ title }}</span>
      <span v-if="query" class="sk-ed-suggest-query">{{ query }}</span>
    </div>
    <p role="status" :class="items.length ? 'sr-only' : 'sk-ed-suggest-empty'">{{ items.length ? `${items.length} to choose from` : `No matches for “${query}”` }}</p>
    <div v-if="items.length" :id="id" ref="list" class="sk-ed-suggest-list" role="listbox" :aria-label="title ?? 'Insert'">
      <div v-for="(g, gi) in groups" :key="gi" :role="g.label ? 'group' : 'presentation'" :aria-label="g.label || undefined">
        <div v-if="g.label" class="sk-ed-suggest-group" aria-hidden="true">{{ g.label }}</div>
        <button
          v-for="{ item, index } in g.items"
          :id="`${id}-${index}`"
          :key="index"
          type="button"
          tabindex="-1"
          role="option"
          class="sk-ed-suggest-item"
          :data-index="index"
          :aria-selected="index === active"
          @mousedown.prevent="choose(index)"
          @mousemove="active = index"
        >
          <span class="sk-ed-suggest-icon"><Icon :name="item.icon" :size="15" /></span>
          <span class="min-w-0 flex-1">
            <span class="sk-ed-suggest-label">{{ item.title }}</span>
            <span v-if="item.description" class="sk-ed-suggest-desc">{{ item.description }}</span>
          </span>
          <Kbd v-if="item.shortcut" :shortcut="item.shortcut" />
        </button>
      </div>
    </div>
  </div>
</template>
