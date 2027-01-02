<script setup lang="ts">
// One thing that is known, and in quieter words who says so. When that is long ago by the source's own rules, also when.
defineProps<{ label: string; source?: string; /** When it said so last, if that is long ago. */ old?: string | null }>();
</script>

<template>
  <div class="flex min-w-0 items-start gap-3 leading-6">
    <dt class="w-[var(--fact-label,7.5rem)] shrink-0 text-muted">{{ label }}</dt>
    <dd class="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 text-ink-2 [overflow-wrap:anywhere]"><span class="min-w-0"><slot /></span><slot name="source"><span v-if="source" class="text-xs text-muted" :title="$t('inventory.asset.from', { name: label, source })">{{ source }}</span></slot><OldMark v-if="old" :at="old" /></dd>
  </div>
</template>
