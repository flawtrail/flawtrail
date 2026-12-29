<script setup lang="ts">
import { computed } from "vue";
import Avatar from "./Avatar.vue";

const props = withDefaults(defineProps<{ people: { name: string; color?: string }[]; max?: number; size?: number }>(), { max: 4, size: 22 });
const shown = computed(() => props.people.slice(0, props.max));
const extra = computed(() => props.people.length - shown.value.length);
const names = computed(() => props.people.map((p) => p.name).join(", "));
</script>

<template>
  <span class="inline-flex items-center" role="img" :aria-label="names">
    <Avatar v-for="(p, i) in shown" :key="i" :name="p.name" :color="p.color" :size="size" ring :class="i > 0 ? '-ml-1.5' : ''" />
    <span v-if="extra > 0" class="-ml-1.5 inline-grid place-items-center rounded-full bg-sunken text-2xs font-medium text-muted ring-2 ring-panel" :style="{ width: `${size}px`, height: `${size}px` }">+{{ extra }}</span>
  </span>
</template>
