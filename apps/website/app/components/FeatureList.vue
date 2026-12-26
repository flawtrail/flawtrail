<script setup lang="ts">
defineProps<{ items: { title: string; text: string }[] }>();
</script>

<template>
  <div class="grid gap-x-12 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
    <div v-for="i in items" :key="i.title">
      <h3 class="site-h3">{{ i.title }}</h3>
      <p class="mt-1.5 max-w-[42ch] text-body text-ink-2">{{ i.text }}</p>
    </div>
  </div>
</template>
