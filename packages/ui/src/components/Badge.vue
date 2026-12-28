<script setup lang="ts">
import type { Tone } from "../types";

withDefaults(defineProps<{ tone?: Tone; color?: string; background?: string }>(), { tone: "neutral" });
</script>

<template>
  <span
    :class="['sk-badge', !color && tone !== 'neutral' && `sk-badge-${tone}`]"
    :style="color ? { color, background: background } : undefined"
  >
    <slot />
  </span>
</template>
