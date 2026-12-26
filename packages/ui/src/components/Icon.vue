<script setup lang="ts">
import { computed, type Component } from "vue";
import { iconComponent } from "../icons";

const props = withDefaults(defineProps<{ name?: string | Component; size?: number; strokeWidth?: number }>(), {
  size: 16,
  strokeWidth: 1.75,
});
const cmp = computed(() => (typeof props.name === "string" || !props.name ? iconComponent(props.name as string) : props.name));
</script>

<template>
  <component :is="cmp" :size="size" :stroke-width="strokeWidth" aria-hidden="true" class="shrink-0" />
</template>
