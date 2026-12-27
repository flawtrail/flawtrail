<script setup lang="ts">
// One part of a long form in a card: what it is about on the left, the fields on the right.
defineProps<{ title: string; help?: string }>();
</script>

<template>
  <section class="grid gap-x-10 gap-y-4 border-t border-line p-5 first:border-t-0 sm:p-6 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
    <header>
      <h2 class="text-sm font-semibold text-ink">{{ title }}</h2>
      <p v-if="help" class="mt-1 text-xs leading-relaxed text-muted">{{ help }}</p>
    </header>
    <div class="flex min-w-0 flex-col gap-5"><slot /></div>
  </section>
</template>
