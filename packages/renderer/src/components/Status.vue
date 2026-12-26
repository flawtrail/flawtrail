<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { statusView } from "./views";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const s = computed(() => statusView(props.values, props.ctx));
</script>

<template>
  <span class="sk-c-status" :data-tone="s.tone" :data-variant="s.variant"><span class="sk-c-status-dot" aria-hidden="true" />{{ s.text }}</span>
</template>
