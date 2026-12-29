<script setup lang="ts">
import { computed } from "vue";
import type { Inspection } from "../../src/inspection";
import RuleList from "./RuleList.vue";

// The rules that make it look as it does. What another rule overrides is crossed out.
const props = defineProps<{ it: Inspection }>();
const own = computed(() => props.it.styles.rules.filter((r) => r.own));
const ours = computed(() => props.it.styles.rules.filter((r) => !r.own));
</script>

<template>
  <section aria-label="Styles" class="flex min-w-0 flex-col gap-4">
    <div class="flex min-w-0 flex-col gap-3">
      <h3 class="text-sm font-semibold">Rules of the theme</h3>
      <RuleList v-if="own.length" :rules="own" />
      <p v-else class="text-sm text-muted">No rule of the theme is about this element.</p>
    </div>
    <details v-if="ours.length">
      <summary class="cursor-pointer text-sm font-semibold">Flawtrail's own rules</summary>
      <div class="mt-3 flex min-w-0 flex-col gap-3"><RuleList :rules="ours" /></div>
    </details>
    <p v-if="it.styles.more" class="text-xs text-muted">{{ it.styles.more }} more rules aren't shown.</p>
    <div>
      <h3 class="mb-1 text-sm font-semibold">Computed</h3>
      <dl class="font-mono text-xs">
        <div v-for="c in it.styles.computed" :key="c.name" class="grid grid-cols-[2fr_3fr] gap-x-3 border-b border-line py-1 last:border-b-0">
          <dt class="text-muted [overflow-wrap:anywhere]">{{ c.name }}</dt>
          <dd class="[overflow-wrap:anywhere]">{{ c.value }}</dd>
        </div>
      </dl>
    </div>
  </section>
</template>
