<script setup lang="ts">
/** Every plugin that comes along: its icon and its name, and a way to its page. */
const groups = await usePlugins();
const all = computed(() => groups.value.flatMap((g) => g.links));
</script>

<template>
  <ul class="flex flex-wrap gap-x-8 gap-y-5">
    <li v-for="p in all" :key="p.to">
      <NuxtLink :to="p.to" class="group flex items-center gap-2.5 text-body font-medium text-ink-2 hover:text-ink"><PluginMark :id="p.id" :size="30" /><span class="group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">{{ p.label }}</span></NuxtLink>
    </li>
  </ul>
</template>
