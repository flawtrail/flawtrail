<script setup lang="ts">
/** Steps that follow each other, along the path of the logo: the dot goes from found to fixed. */
defineProps<{ steps: { title: string; text: string }[] }>();
const colour = (i: number, all: number) => (i === all - 1 ? "fixed" : i === all - 2 ? "fixing" : "found");
</script>

<template>
  <ol class="flex flex-col gap-9">
    <li v-for="(s, i) in steps" :key="s.title" class="relative pl-9 not-last:before:absolute not-last:before:-bottom-12 not-last:before:left-[0.4375rem] not-last:before:top-3 not-last:before:w-0.5 not-last:before:bg-line">
      <span class="absolute left-0 top-1.5 size-4 rounded-full ring-4 ring-panel" :style="{ background: `var(--sk-mark-${colour(i, steps.length)})` }" aria-hidden="true" />
      <h3 class="site-h3">{{ s.title }}</h3>
      <p class="mt-1 max-w-[62ch] text-body text-ink-2">{{ s.text }}</p>
    </li>
  </ol>
</template>
