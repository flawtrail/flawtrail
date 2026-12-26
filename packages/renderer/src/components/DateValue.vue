<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { dateText } from "./views";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const text = computed(() => dateText(props.values, props.ctx));
</script>

<template>
  <span class="sk-c-date">{{ text }}</span>
</template>
