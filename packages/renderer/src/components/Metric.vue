<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { str } from "./util";
import { metricView } from "./views";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const m = computed(() => metricView(props.values, props.values.better));
</script>

<template>
  <div class="sk-c-metric" :data-size="str(values.size)">
    <div class="sk-c-metric-label">{{ m.label }}</div>
    <div class="sk-c-metric-value">
      {{ m.value }}<span v-if="m.unit" class="sk-c-metric-unit">{{ m.unit }}</span>
    </div>
    <div v-if="m.delta || m.note" class="sk-c-metric-foot">
      <span v-if="m.delta" class="sk-c-delta" :data-good="m.good"><span v-if="m.arrow" class="sk-c-delta-arrow">{{ m.arrow }}</span>{{ m.delta }}</span>
      <span v-if="m.note" class="sk-c-metric-note">{{ m.note }}</span>
    </div>
  </div>
</template>
