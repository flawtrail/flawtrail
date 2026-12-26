<script setup lang="ts">
import { Avatar, Icon } from "@flawtrail/ui";

// The face of a person, an agent or a plugin. The last two are marked, so nobody
// mistakes their work for a human's. PersonName puts the name beside it.
const props = withDefaults(defineProps<{ person: { name: string; kind?: string | null }; size?: number }>(), { size: 20 });
const box = computed(() => ({ width: `${props.size}px`, height: `${props.size}px` }));
</script>

<template>
  <span v-if="person.kind === 'agent'" class="grid shrink-0 place-items-center rounded-full bg-accent-soft text-accent" :style="box" title="Agent"><Icon name="bot" :size="size / 2 + 2" /></span>
  <span v-else-if="person.kind === 'plugin'" class="grid shrink-0 place-items-center rounded-full bg-sunken text-muted" :style="box" title="Plugin"><Icon name="blocks" :size="size / 2 + 2" /></span>
  <Avatar v-else :name="person.name" :size="size" />
</template>
