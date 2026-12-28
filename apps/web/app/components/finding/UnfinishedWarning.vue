<script setup lang="ts">
import { Icon } from "@flawtrail/ui";
import type { UnfinishedLine } from "./UnfinishedList.vue";

// The same before QA and before a delivery, above what plugins have to say. It stops nobody.
const props = defineProps<{ items: UnfinishedLine[] }>();
defineEmits<{ go: [index: number] }>();

const title = computed(() => {
  const todos = props.items.filter((x) => x.text).length;
  const empty = props.items.length - todos;
  if (!empty) return $t("findings.unfinished.todos", { count: todos });
  return todos ? $t("findings.unfinished.both", { todos: $t("findings.todos.count", { count: todos }), empty: $t("findings.unfinished.sections", { count: empty }) }) : $t("findings.unfinished.sections", { count: empty });
});
</script>

<template>
  <section v-if="items.length" class="rounded-md bg-[var(--sk-attention-soft)] px-3 py-2.5 text-sm text-ink-2" :aria-label="title">
    <p class="mb-1 flex gap-2 font-medium text-ink"><Icon name="list-todo" :size="15" class="mt-0.5 shrink-0 text-warning" />{{ title }}</p>
    <UnfinishedList :items="items" @go="$emit('go', $event)" />
  </section>
</template>
