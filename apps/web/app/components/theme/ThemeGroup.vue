<script setup lang="ts">
defineProps<{ title?: string; help?: string }>();
</script>

<template>
  <section class="flex flex-col gap-3 border-b border-line px-5 py-5 last:border-b-0">
    <header v-if="title">
      <h3 class="text-[0.8125rem] font-semibold text-ink">{{ title }}</h3>
      <p v-if="help" class="mt-0.5 text-xs text-muted">{{ help }}</p>
    </header>
    <slot />
  </section>
</template>
