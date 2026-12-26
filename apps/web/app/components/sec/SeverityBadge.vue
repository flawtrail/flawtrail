<script setup lang="ts">
import { SEVERITY_META, cvssShift, type Severity } from "@flawtrail/core";
import { Tooltip } from "@flawtrail/ui";

// A severity, the strongest colour in the app. `pill` for lists, `dot` where
// space is tight, `solid` for the one place that must shout (finding header).
// `score` is the CVSS score. It stands in the badge when it says the same as
// the severity, and beside it with a word about it when it doesn't: "High 6.5"
// reads as a mistake to anybody who knows that 6.5 is Medium.
const props = withDefaults(defineProps<{ severity: string; variant?: "pill" | "dot" | "solid" | "square"; short?: boolean; score?: number | null }>(), { variant: "pill" });
const meta = computed(() => SEVERITY_META[props.severity as Severity] ?? { label: props.severity, short: props.severity.slice(0, 1).toUpperCase() });
const sev = computed(() => (props.severity in SEV_TEXT ? (props.severity as Severity) : "info"));
const shift = computed(() => cvssShift(props.severity, props.score));
</script>

<template>
  <span v-if="variant === 'dot'" class="inline-flex items-center gap-1.5 text-sm whitespace-nowrap text-ink-2">
    <span :class="['inline-block size-2 shrink-0 rounded-full', SEV_BG[sev]]" aria-hidden="true" />
    {{ short ? meta.short : meta.label }}
  </span>
  <span
    v-else-if="variant === 'square'"
    :class="['inline-grid size-5 shrink-0 place-items-center rounded-xs text-2xs font-bold', SEV_SOLID[sev]]"
    :title="meta.label"
    :aria-label="meta.label"
  >
    {{ meta.short }}
  </span>
  <span v-else class="inline-flex h-[1.375rem] items-stretch overflow-hidden rounded-md text-xs whitespace-nowrap">
    <span :class="['inline-flex items-center gap-1 px-2 font-semibold', variant === 'solid' ? SEV_SOLID[sev] : SEV_SOFT[sev]]">
      {{ short ? meta.short : meta.label }}
      <span v-if="score != null && !shift" class="font-mono font-medium opacity-80"><span class="sr-only">CVSS </span>{{ score.toFixed(1) }}</span>
    </span>
    <Tooltip v-if="shift" :content="`CVSS scores the flaw by itself. The testers rated this one ${shift.raised ? 'higher' : 'lower'}, for what it means here.`">
      <span class="inline-flex items-center gap-1 rounded-r-md border border-l-0 border-line bg-sunken px-2 text-ink-2">
        {{ shift.raised ? "Raised" : "Lowered" }} from CVSS
        <span class="font-medium tabular-nums text-ink">{{ score!.toFixed(1) }}</span>
        {{ SEVERITY_META[shift.from].label }}
      </span>
    </Tooltip>
  </span>
</template>
