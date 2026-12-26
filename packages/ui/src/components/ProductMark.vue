<script setup lang="ts">
/** The logo of the product: an F that is a path, and the finding on it. The dot can show how far a finding has come. */
withDefaults(
  defineProps<{
    dot?: "found" | "fixing" | "fixed";
    size?: number;
    /** Draws itself once: the dot goes up the path and leaves the F behind. */
    drawn?: boolean;
  }>(),
  { dot: "found", size: 32 },
);
</script>

<template>
  <svg viewBox="0 0 48 48" :width="size" :height="size" fill="none" aria-hidden="true" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" :class="['shrink-0', drawn && 'sk-mark-drawn']">
    <path d="M11 42V20A12 12 0 0 1 23 8h15" stroke="var(--sk-mark)" />
    <path d="M11 42V36A12 12 0 0 1 23 24h1" stroke="var(--sk-mark)" />
    <circle cx="35.2" cy="24" r="5.2" :style="{ fill: `var(--sk-mark-${dot})` }" class="transition-[fill] duration-500" />
  </svg>
</template>
