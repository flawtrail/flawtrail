<script setup lang="ts">
// Who did or has something: a person, an agent or a plugin.
defineProps<{ person: { name: string; kind?: string | null } | null | undefined; size?: number; muted?: boolean }>();
</script>

<template>
  <span v-if="person" class="inline-flex min-w-0 items-center gap-1.5">
    <PersonAvatar :person="person" :size="size" />
    <span :class="['truncate', muted ? 'text-muted' : 'text-ink-2']">{{ person.name }}</span>
  </span>
  <span v-else class="text-faint">—</span>
</template>
