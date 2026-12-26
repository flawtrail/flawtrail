<script setup lang="ts">
// A finding or engagement reference (F-07, PT-26-014). Identifiers are set in
// the monospace face so they read as identifiers, nowhere else.
defineProps<{ value: string | null | undefined; muted?: boolean }>();
</script>

<template>
  <span v-if="value" :class="['font-mono text-[0.75rem] font-medium tracking-tight whitespace-nowrap tabular-nums', muted ? 'text-muted' : 'text-ink-2']">{{ value }}</span>
  <span v-else class="text-xs text-faint" title="Gets a number when it leaves triage">—</span>
</template>
