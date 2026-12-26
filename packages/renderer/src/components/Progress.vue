<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { progressView } from "./views";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const p = computed(() => progressView(props.values, props.ctx));
</script>

<template>
  <div class="sk-c-progress" :data-tone="p.tone">
    <div class="sk-c-progress-head">
      <span class="sk-c-progress-label">{{ p.label }}</span>
      <span v-if="p.text" class="sk-c-progress-value">{{ p.text }}</span>
    </div>
    <div class="sk-c-progress-track">
      <div class="sk-c-progress-fill" :style="{ width: `${p.pct}%` }" />
      <div v-if="p.target !== null" class="sk-c-progress-target" :style="{ left: `${p.target}%` }" />
    </div>
    <div v-if="p.note" class="sk-c-progress-note">{{ p.note }}</div>
  </div>
</template>
