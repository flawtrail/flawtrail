<script setup lang="ts">
import { SEVERITIES, SEVERITY_META, type SeverityCounts } from "@flawtrail/core";

// Findings by severity as one thin stacked bar, with the counts beside it.
// Identity is never colour alone: each count carries its letter.
const props = withDefaults(defineProps<{ counts: SeverityCounts; showInfo?: boolean; bar?: boolean; size?: "sm" | "md" }>(), { showInfo: false, bar: true, size: "sm" });
const shown = computed(() => SEVERITIES.filter((s) => props.showInfo || s !== "info"));
const total = computed(() => shown.value.reduce((n, s) => n + (props.counts[s] ?? 0), 0));
</script>

<template>
  <div class="flex min-w-0 items-center gap-3">
    <div v-if="bar" :class="['flex min-w-16 flex-1 gap-[2px] overflow-hidden rounded-full bg-sunken', size === 'md' ? 'h-2' : 'h-1.5']" role="img" :aria-label="shown.map((s) => `${counts[s]} ${SEVERITY_META[s].label}`).join(', ')">
      <template v-for="s in shown" :key="s">
        <span v-if="counts[s]" :class="['h-full', SEV_BG[s]]" :style="{ width: `${(counts[s] / Math.max(total, 1)) * 100}%` }" />
      </template>
    </div>
    <div class="flex shrink-0 items-center gap-2.5 text-xs tabular-nums">
      <span v-for="s in shown" :key="s" :class="['inline-flex items-center gap-1', counts[s] ? 'text-ink-2' : 'text-faint']" :title="SEVERITY_META[s].label">
        <span :class="['inline-block size-1.5 rounded-full', counts[s] ? SEV_BG[s] : 'bg-line-strong']" aria-hidden="true" />
        <span class="font-medium">{{ counts[s] ?? 0 }}</span>
        <span class="sr-only">{{ SEVERITY_META[s].label }}</span>
        <span aria-hidden="true" class="text-faint">{{ SEVERITY_META[s].short }}</span>
      </span>
    </div>
  </div>
</template>
