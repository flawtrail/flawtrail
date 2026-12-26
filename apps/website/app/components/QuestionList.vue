<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import type { Question } from "#site/composables/useQuestions";

defineProps<{ questions: Question[] }>();
</script>

<template>
  <div class="divide-y divide-line border-y border-line">
    <details v-for="q in questions" :key="q.ask" class="group">
      <summary class="flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-4 text-body font-semibold text-ink hover:text-accent [&::-webkit-details-marker]:hidden">
        <h3>{{ q.ask }}</h3>
        <ChevronDown :size="18" class="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <p class="max-w-[68ch] pb-5 text-body text-ink-2">{{ q.answer }}<template v-if="q.more">{{ " " }}<NuxtLink :to="q.more.to" class="site-link">{{ q.more.label }}</NuxtLink></template></p>
    </details>
  </div>
</template>
