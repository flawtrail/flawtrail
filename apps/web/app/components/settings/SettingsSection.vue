<script setup lang="ts">
/** `stacked`: the title above, and the content as wide as the card. */
defineProps<{ title: string; description?: string; stacked?: boolean }>();
</script>

<template>
  <section :class="['sk-card mb-5 grid gap-x-8 gap-y-4 p-5 sm:p-6', !stacked && 'xl:grid-cols-[minmax(0,220px)_minmax(0,1fr)]']">
    <header>
      <h2 class="sk-card-title">{{ title }}</h2>
      <p v-if="description" class="mt-1 text-xs leading-relaxed text-muted">{{ description }}</p>
    </header>
    <div :class="['flex min-w-0 flex-col gap-4', !stacked && 'max-w-xl']"><slot /></div>
  </section>
</template>
