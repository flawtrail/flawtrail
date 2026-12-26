<script setup lang="ts">
defineProps<{ guides: { to: string; label: string; says: string; icon: string; logo?: string; colour?: string }[] }>();
</script>

<template>
  <ul class="grid gap-x-10 gap-y-8 sm:grid-cols-2">
    <li v-for="g in guides" :key="g.to" class="flex gap-4">
      <GuideMark :icon="g.icon" :logo="g.logo" :colour="g.colour" />
      <div>
        <h3 class="site-h3"><NuxtLink :to="g.to" class="hover:text-accent hover:underline hover:decoration-1 hover:underline-offset-4">{{ g.label }}</NuxtLink></h3>
        <p class="mt-1 max-w-[44ch] text-body text-ink-2">{{ g.says }}</p>
      </div>
    </li>
  </ul>
</template>
