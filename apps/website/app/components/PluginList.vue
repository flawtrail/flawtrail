<script setup lang="ts">
/** Plugins one below the other, with what each is for. */
defineProps<{ plugins: { id: string; to: string; label: string; says: string }[] }>();
</script>

<template>
  <ul class="flex flex-col gap-7">
    <li v-for="p in plugins" :key="p.id" class="flex gap-4">
      <PluginMark :id="p.id" />
      <div>
        <h3 class="site-h3"><NuxtLink :to="p.to" class="hover:text-accent hover:underline hover:decoration-1 hover:underline-offset-4">{{ p.label }}</NuxtLink></h3>
        <p class="mt-0.5 max-w-[62ch] text-body text-ink-2">{{ p.says }}</p>
      </div>
    </li>
  </ul>
</template>
