<script setup lang="ts">
import { Avatar, Icon } from "@flawtrail/ui";

// The face of a person, an agent, a plugin or a group. All but the first are marked,
// so nobody mistakes their work for a human's. PersonName puts the name beside it.
const props = withDefaults(defineProps<{ person: { name: string; kind?: string | null }; size?: number }>(), { size: 20 });
const box = computed(() => ({ width: `${props.size}px`, height: `${props.size}px` }));
</script>

<template>
  <span v-if="person.kind === 'agent'" class="grid shrink-0 place-items-center rounded-full bg-accent-soft text-accent" :style="box" role="img" :title="$t('app.person.agent')" :aria-label="$t('app.person.agent')"><Icon name="bot" :size="size / 2 + 2" /></span>
  <span v-else-if="person.kind === 'plugin'" class="grid shrink-0 place-items-center rounded-full bg-sunken text-muted" :style="box" role="img" :title="$t('app.person.plugin')" :aria-label="$t('app.person.plugin')"><Icon name="blocks" :size="size / 2 + 2" /></span>
  <span v-else-if="person.kind === 'group'" class="grid shrink-0 place-items-center rounded-md bg-sunken text-ink-2" :style="box" role="img" :title="$t('app.person.group')" :aria-label="$t('app.person.group')"><Icon name="users-round" :size="size / 2 + 2" /></span>
  <Avatar v-else :name="person.name" :size="size" />
</template>
