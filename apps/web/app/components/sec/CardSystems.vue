<script setup lang="ts">
// What somebody or a group looks after, in the card behind their name.
defineProps<{ systems: { id: string; key: string; name: string }[] }>();
const emit = defineEmits<{ open: [] }>();
const SHOWN = 5;
</script>

<template>
  <div v-if="systems.length" class="border-t border-line px-4 py-3">
    <p class="mb-1 text-xs text-muted">{{ $t("app.person.looksAfter") }}</p>
    <ul class="flex flex-col gap-1">
      <li v-for="s in systems.slice(0, SHOWN)" :key="s.id" class="min-w-0">
        <NuxtLink :to="`/systems/${s.id}`" class="flex min-w-0 items-baseline gap-2 text-sm hover:underline" @click="emit('open')"><span class="shrink-0 font-mono text-xs text-muted">{{ s.key }}</span><span class="truncate text-ink-2">{{ s.name }}</span></NuxtLink>
      </li>
    </ul>
    <p v-if="systems.length > SHOWN" class="mt-1 text-xs text-muted">{{ $t("app.person.andMore", { count: systems.length - SHOWN }) }}</p>
  </div>
</template>
