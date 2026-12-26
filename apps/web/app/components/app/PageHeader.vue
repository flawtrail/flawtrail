<script setup lang="ts">
defineProps<{ title: string; description?: string }>();
</script>

<template>
  <header class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-5 sm:gap-x-6 sm:gap-y-3 sm:pb-6">
    <div class="min-w-0 max-sm:contents @[36rem]/page:flex-1">
      <h1 class="font-display text-[1.625rem] font-extrabold leading-tight tracking-[-0.04em] sm:text-[1.875rem] text-ink">{{ title }}</h1>
      <p v-if="description" class="max-w-2xl max-sm:order-last max-sm:w-full sm:mt-1.5 text-[0.84375rem] leading-relaxed text-muted">{{ description }}</p>
    </div>
    <div v-if="$slots.default" class="flex flex-wrap items-center gap-2 @[36rem]/page:self-start [&>button]:min-h-9 [&>a]:min-h-9"><slot /></div>
  </header>
</template>
