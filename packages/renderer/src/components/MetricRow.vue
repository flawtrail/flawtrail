<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { metricRowView } from "./views";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const items = computed(() => metricRowView(props.values));
</script>

<template>
  <div class="sk-c-metrics" :style="{ '--cols': Math.max(items.length, 1) }">
    <div v-for="(r, i) in items" :key="i" class="sk-c-metrics-cell">
      <div class="sk-c-metric-label">{{ r.label }}</div>
      <div class="sk-c-metric-value">{{ r.value }}<span v-if="r.unit" class="sk-c-metric-unit">{{ r.unit }}</span></div>
      <div v-if="r.delta" class="sk-c-metric-foot">
        <span class="sk-c-delta" :data-good="r.good"><span v-if="r.arrow" class="sk-c-delta-arrow">{{ r.arrow }}</span>{{ r.delta }}</span>
      </div>
    </div>
    <p v-if="!items.length" class="sk-c-empty">{{ ctx.t("noData") }}</p>
  </div>
</template>
