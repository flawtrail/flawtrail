<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { str } from "./util";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const key = computed(() => str(props.values.field));
const def = computed(() => props.ctx.fieldDefs.find((d) => d.key === key.value));
const text = computed(() => props.ctx.field(key.value));
</script>

<template>
  <span class="sk-c-field" :data-empty="!text || undefined">{{ text || (ctx.mode === "editor" ? `[${def?.label ?? (key || "field")}]` : str(values.fallback)) }}</span>
</template>
