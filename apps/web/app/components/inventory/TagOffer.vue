<script setup lang="ts">
// Tags to press, under a field where they are written with commas between them. A second press takes one out again.
defineProps<{ offered: string[] }>();
const text = defineModel<string>({ required: true });
const written = computed(() => [...new Set(text.value.split(",").map((t) => t.trim()).filter(Boolean))]);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const has = (tag: string) => written.value.some((t) => same(t, tag));
const flip = (tag: string) => (text.value = (has(tag) ? written.value.filter((t) => !same(t, tag)) : [...written.value, tag]).join(", "));
</script>

<template>
  <div v-if="offered.length" class="flex flex-wrap gap-1.5">
    <button v-for="t in offered" :key="t" type="button" :aria-pressed="has(t)" :class="['max-w-full rounded-xs border px-2 py-1 text-left text-xs [overflow-wrap:anywhere]', has(t) ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-ink-2 hover:bg-hover']" @click="flip(t)">{{ t }}</button>
  </div>
</template>
