<script setup lang="ts">
import { computed, onErrorCaptured, ref, watch } from "vue";
import { resolveProps } from "@flawtrail/core";
import type { RenderContext } from "../context";

// Mounts one component (built-in or custom) with resolved props. A component
// that throws renders an inline error instead of breaking the document.

const props = defineProps<{ name: string; props: Record<string, unknown>; inline: boolean; ctx: RenderContext }>();

const def = computed(() => props.ctx.components.find((c) => c.name === props.name));
const values = computed(() => (def.value ? resolveProps(def.value.args, props.props) : {}));
const error = ref<string | null>(null);

watch([() => props.props, () => props.name], () => (error.value = null), { deep: true });

onErrorCaptured((err) => {
  error.value = err instanceof Error ? err.message : String(err);
  return false;
});
</script>

<template>
  <span v-if="!def" class="sk-cmp-error" data-atom>Unknown component “{{ name }}”</span>
  <span v-else-if="error" class="sk-cmp-error" data-atom>{{ def.label }}: {{ error }}</span>
  <span v-else-if="inline" class="sk-cmp-inline" :data-name="name" data-atom>
    <component :is="def.component" :values="values" :ctx="ctx" :def="def" inline />
  </span>
  <component :is="def.component" v-else :values="values" :ctx="ctx" :def="def" :inline="false" />
</template>
