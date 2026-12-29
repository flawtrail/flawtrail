<script setup lang="ts">
// The icon of a component in the library. The built-in ones are quieter than what somebody here has made.
withDefaults(defineProps<{ name: string; quiet?: boolean; size?: "md" | "lg" }>(), { size: "md" });

const TONES: Record<string, string> = {
  briefcase: "bg-info-soft text-info",
  target: "bg-success-soft text-success",
  table: "bg-sev-low-soft text-sev-low-ink",
  milestone: "bg-warning-soft text-warning",
};
</script>

<template>
  <span :class="['grid size-10 shrink-0 place-items-center rounded-xl', quiet ? 'border border-line bg-panel text-ink-2' : (TONES[name] ?? 'bg-accent-soft text-accent')]">
    <Icon :name="name" :size="20" />
  </span>
</template>
