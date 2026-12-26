<script setup lang="ts">
import { computed } from "vue";
import type { Tone } from "../types";

const props = withDefaults(defineProps<{ tone?: Tone; color?: string; background?: string }>(), { tone: "neutral" });
const toneClass = computed(
  () =>
    ({
      neutral: "bg-hover text-ink-2",
      info: "bg-info-soft text-info",
      warning: "bg-warning-soft text-warning",
      success: "bg-success-soft text-success",
      accent: "bg-accent-soft text-accent",
      muted: "bg-hover text-muted",
      danger: "bg-danger-soft text-danger",
      attention: "bg-attention-soft text-warning",
    })[props.tone],
);
</script>

<template>
  <span
    :class="['inline-flex h-5 items-center gap-1 rounded-xs px-1.5 text-xs font-medium whitespace-nowrap', color ? '' : toneClass]"
    :style="color ? { color, background: background } : undefined"
  >
    <slot />
  </span>
</template>
