<script setup lang="ts">
import type { Component } from "vue";
import Icon from "./Icon.vue";

defineProps<{ icon?: string | Component; title: string; description?: string; compact?: boolean }>();
</script>

<template>
  <div :class="['flex flex-col items-center text-center', compact ? 'gap-2 px-4 py-8' : 'gap-3 px-6 py-16']">
    <span v-if="icon" class="grid size-10 place-items-center rounded-full bg-sunken text-faint">
      <Icon :name="icon" :size="19" />
    </span>
    <div class="max-w-sm">
      <p class="text-md font-medium text-ink">{{ title }}</p>
      <p v-if="description" class="mt-1 text-sm text-muted">{{ description }}</p>
    </div>
    <div v-if="$slots.default" class="mt-1 flex flex-wrap items-center justify-center gap-2"><slot /></div>
  </div>
</template>
