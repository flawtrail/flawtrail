<script setup lang="ts">
/** Words and what they mean, with a line between them. */
defineProps<{ items: { title: string; text: string }[]; /** Beside something else, with less room. */ narrow?: boolean }>();
</script>

<template>
  <dl class="divide-y divide-line border-y border-line">
    <div v-for="i in items" :key="i.title" :class="['grid gap-x-8 gap-y-1 py-4', narrow ? 'sm:max-lg:grid-cols-[13rem_1fr] xl:grid-cols-[11rem_1fr]' : 'sm:grid-cols-[13rem_1fr]']">
      <dt class="text-body font-semibold text-ink">{{ i.title }}</dt>
      <dd class="max-w-[62ch] text-body text-ink-2">{{ i.text }}</dd>
    </div>
  </dl>
</template>
