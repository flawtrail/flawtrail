<script setup lang="ts">
/** One of several tools, each with its logo. */
defineProps<{ /** What is chosen, for people who can't see the buttons together. */ label: string; items: readonly { name: string; logo: string; colour: string }[] }>();
const at = defineModel<number>({ required: true });
</script>

<template>
  <div role="group" :aria-label="label" class="flex flex-wrap gap-2">
    <button
      v-for="(t, i) in items"
      :key="t.name"
      type="button"
      :aria-pressed="i === at"
      :class="['flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium', i === at ? 'border-accent bg-accent-soft text-ink' : 'border-line bg-panel text-ink-2 hover:border-line-strong hover:text-ink']"
      @click="at = i"
    >
      <BrandLogo :name="t.logo" size="17" :class="t.colour" aria-hidden="true" />{{ t.name }}
    </button>
  </div>
</template>
