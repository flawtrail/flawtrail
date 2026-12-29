<script setup lang="ts">
import { computed, inject, onErrorCaptured, ref, watch } from "vue";
import { resolveProps } from "@flawtrail/core";
import { findComponent, type RenderContext } from "../context";
import { AROUND, NOTHING_AROUND, nestingError } from "../custom/runtime";

// Mounts one component (built-in or custom) with resolved props. A component
// that throws renders an inline error instead of breaking the document.

const props = defineProps<{ name: string; props: Record<string, unknown>; inline: boolean; ctx: RenderContext }>();

const { names } = inject(AROUND, NOTHING_AROUND);
const def = computed(() => findComponent(props.ctx, props.name, names));
const nesting = computed(() => def.value && nestingError(def.value, names));
const values = computed(() => {
  const given = def.value ? resolveProps(def.value.args, props.props) : {};
  const { trace } = props.ctx;
  trace?.drawn.set(trace.at, { component: { name: props.name, values: given }, turns: [], values: () => [] });
  return given;
});
const error = ref<string | null>(null);

watch([() => props.props, () => props.name], () => (error.value = null), { deep: true });

onErrorCaptured((err) => {
  error.value = err instanceof Error ? err.message : String(err);
  return false;
});
</script>

<template>
  <span v-if="!def" class="sk-cmp-error" data-atom :data-missing="name">{{ ctx.missing(name) }}</span>
  <span v-else-if="nesting || error" class="sk-cmp-error" data-atom>{{ def.label }}: {{ nesting || error }}</span>
  <span v-else-if="inline" class="sk-cmp-inline" :data-name="name" data-atom>
    <component :is="def.component" :values="values" :ctx="ctx" :def="def" inline />
  </span>
  <component :is="def.component" v-else :values="values" :ctx="ctx" :def="def" :inline="false" />
</template>
