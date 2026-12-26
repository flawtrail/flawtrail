<script setup lang="ts">
import { SEVERITY_META, cvssShift, severityFromScore } from "@flawtrail/core";
import { Tooltip } from "@flawtrail/ui";

// A CVSS score in the colour of what it gives. `rated` is the severity of the
// finding: where that is another one, the score says in words what it gives.
const props = defineProps<{ cvss: { score: number; vector: string; version: string } | null; rated?: string }>();
const sev = computed(() => severityFromScore(props.cvss?.score) ?? "info");
const shift = computed(() => (props.rated ? cvssShift(props.rated, props.cvss?.score) : null));
</script>

<template>
  <Tooltip v-if="cvss" :content="cvss.vector">
    <span class="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span :class="['font-mono text-sm font-semibold tabular-nums', SEV_TEXT[sev]]">{{ cvss.score.toFixed(1) }}</span>
      <span v-if="shift" class="text-xs text-ink-2">{{ SEVERITY_META[shift.from].label }}</span>
      <span class="text-2xs text-faint">CVSS {{ cvss.version }}</span>
    </span>
  </Tooltip>
  <span v-else class="text-xs text-faint">No CVSS</span>
</template>
