<script setup lang="ts">
import { Button } from "@flawtrail/ui";
import { watchDebounced } from "@vueuse/core";
import type { SimilarFinding } from "~/utils/finding-types";

// While somebody types the title of a new finding: the same problem in earlier
// engagements, and its text to start from.
const props = defineProps<{ engagementId: string; title: string; systemId?: string | null }>();
/** The finding whose text the new one starts from. */
const picked = defineModel<string | null>({ default: null });

const found = ref<SimilarFinding[]>([]);
const chosen = ref<SimilarFinding | null>(null);
watch(picked, (id) => !id && (chosen.value = null));
// Going on with the title doesn't take away what was chosen.
const items = computed(() => (chosen.value ? [chosen.value, ...found.value.filter((f) => f.id !== chosen.value!.id)] : found.value));

let last = 0;
watchDebounced(
  () => [props.engagementId, props.title.trim(), props.systemId] as const,
  async ([id, title, systemId], old) => {
    if (old && old[0] !== id) picked.value = null;
    const n = ++last;
    const r = title.length < 3 ? { items: [] } : await $fetch<{ items: SimilarFinding[] }>(`/api/engagements/${id}/findings/similar`, { query: { title, systemId: systemId || undefined } }).catch(() => ({ items: [] }));
    if (n === last) found.value = r.items;
  },
  { debounce: 300, immediate: true },
);
function choose(f: SimilarFinding) {
  const on = picked.value !== f.id;
  chosen.value = on ? f : null;
  picked.value = on ? f.id : null;
}
</script>

<template>
  <section v-if="items.length" aria-label="Similar findings" class="rounded-md border border-line px-3 py-2.5">
    <h3 class="mb-2 text-xs font-medium text-muted">Similar findings</h3>
    <FindingEarlier :items="items">
      <template #default="{ item }">
        <Button v-if="item.parts.length" size="xs" :variant="picked === item.id ? 'primary' : 'secondary'" :icon="picked === item.id ? 'check' : undefined" :aria-pressed="picked === item.id" @click="choose(item)">Reuse text</Button>
      </template>
    </FindingEarlier>
    <p v-if="chosen" class="mt-2 border-t border-line pt-2 text-xs text-muted">
      Copies the description, impact and recommendation. Steps, targets and evidence aren't copied.
      <span v-if="chosen.customer" class="text-warning">The text is from another customer, so check it for names.</span>
    </p>
  </section>
</template>
