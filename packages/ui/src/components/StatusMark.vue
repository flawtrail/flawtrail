<script setup lang="ts">
import { computed } from "vue";

import type { Tone } from "../types";
const props = withDefaults(defineProps<{ tone?: Tone; label?: string; size?: "xs" | "sm" }>(), { tone: "neutral", size: "sm" });
const dot = computed(
  () =>
    ({
      neutral: "border-[1.5px] border-muted bg-transparent",
      info: "bg-info",
      warning: "bg-warning",
      success: "bg-success",
      accent: "bg-accent",
      muted: "bg-faint/50",
      danger: "bg-danger",
      attention: "bg-attention",
    })[props.tone],
);
</script>

<template>
  <span :class="['inline-flex items-center gap-1.5 whitespace-nowrap', size === 'xs' ? 'text-xs' : 'text-sm', 'text-ink-2']">
    <span :class="['inline-block size-2 shrink-0 rounded-full', dot]" aria-hidden="true" />
    <span v-if="label">{{ label }}</span>
  </span>
</template>
