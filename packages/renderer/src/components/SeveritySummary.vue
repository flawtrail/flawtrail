<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { severitySummaryView } from "./views";

// How many findings of each severity: five figures and a total, with a
// proportion bar whose segments use the theme's severity colours.
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const view = computed(() => severitySummaryView(props.values, props.ctx));
</script>

<template>
  <div class="sk-c-sevsum">
    <div class="sk-c-sevsum-figs">
      <div v-for="f in view.figures" :key="f.severity" class="sk-c-sevsum-fig" :data-sev="f.severity" :data-zero="f.count === 0 ? '' : undefined">
        <div class="sk-c-sevsum-n">{{ f.count }}</div>
        <div class="sk-c-sevsum-label">{{ f.label }}</div>
      </div>
      <div class="sk-c-sevsum-fig sk-c-sevsum-total">
        <div class="sk-c-sevsum-n">{{ view.total }}</div>
        <div class="sk-c-sevsum-label">{{ ctx.t("total") }}</div>
      </div>
    </div>
    <div v-if="view.bar" class="sk-c-sevsum-bar" role="img" :aria-label="view.summary">
      <span v-for="f in view.figures.filter((x) => x.count)" :key="f.severity" :data-sev="f.severity" :style="{ flexGrow: f.count }" />
    </div>
  </div>
</template>
