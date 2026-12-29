<script setup lang="ts">
defineProps<{ items: { title: string; text: string; more?: { to: string; label: string } }[]; /** Right under the title of the page, and not under a heading of its own. */ first?: boolean }>();
</script>

<template>
  <div :class="['grid gap-x-12 gap-y-9 sm:grid-cols-2', items.length !== 4 && 'lg:grid-cols-3']">
    <div v-for="i in items" :key="i.title">
      <component :is="first ? 'h2' : 'h3'" class="site-h3">{{ i.title }}</component>
      <p :class="['mt-1.5 text-body text-ink-2', items.length !== 4 ? 'max-w-[42ch]' : 'max-w-[52ch]']">{{ i.text }}</p>
      <p v-if="i.more" class="mt-2"><NuxtLink :to="i.more.to" class="site-link text-body">{{ i.more.label }}</NuxtLink></p>
    </div>
  </div>
</template>
