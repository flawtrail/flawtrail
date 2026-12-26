<script setup lang="ts">
// A document's classification label, in neutral app styling (the themed
// colours belong to the printed document).
const props = defineProps<{ label: string }>();
const text = computed(() => (props.label ? props.label.charAt(0).toUpperCase() + props.label.slice(1) : ""));
const dot = computed(() => ({ public: "#3e6b52", internal: "#1f5a6e", confidential: "#a8443a", restricted: "#a8443a" })[props.label] ?? "#8b9499");
</script>

<template>
  <span v-if="label" class="inline-flex items-center gap-1.5 text-xs text-muted">
    <span class="size-1.5 rounded-full" :style="{ background: dot }" />{{ text }}
  </span>
</template>
