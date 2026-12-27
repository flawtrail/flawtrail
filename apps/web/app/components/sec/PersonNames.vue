<script setup lang="ts">
// Several people or groups where there is room for one: the first by name, and how many more.
const props = defineProps<{ people: { id: string; name: string; kind?: string | null }[]; size?: number }>();
const all = computed(() => props.people.map((p) => p.name).join(", "));
</script>

<template>
  <span v-if="people.length" class="inline-flex max-w-full min-w-0 items-center gap-1.5" :title="people.length > 1 ? all : undefined">
    <PersonName :person="people[0]" :size="size ?? 18" />
    <span v-if="people.length > 1" class="shrink-0 text-xs text-muted" :aria-label="$t('app.person.andMore', { count: people.length - 1 })">+{{ people.length - 1 }}</span>
  </span>
  <span v-else class="text-faint">—</span>
</template>
