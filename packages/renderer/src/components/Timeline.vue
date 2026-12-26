<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { timelineView } from "./views";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const items = computed(() => timelineView(props.values, props.ctx));
</script>

<template>
  <ol class="sk-c-timeline">
    <li v-for="(it, i) in items" :key="i" :data-state="it.state">
      <span class="sk-c-timeline-date">{{ it.date }}</span>
      <span class="sk-c-timeline-mark" aria-hidden="true" />
      <div class="sk-c-timeline-body">
        <div class="sk-c-timeline-title">{{ it.title }}</div>
        <div v-if="it.detail" class="sk-c-timeline-detail">{{ it.detail }}</div>
      </div>
    </li>
    <li v-if="!items.length" class="sk-c-empty">{{ ctx.t("noData") }}</li>
  </ol>
</template>
