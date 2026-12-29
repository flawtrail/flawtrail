<script setup lang="ts">
import { PaneDivider } from "@flawtrail/ui";
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from "vue";
import type { State } from "../../src/inspection";
import InspectorPane from "./InspectorPane.vue";

// The inspector at the right of the pages, or below them where there is no room beside them.
defineProps<{ open: boolean; state: State }>();

const all = useTemplateRef<HTMLElement>("all");
const room = ref({ width: 0, height: 0 });
const watcher = new ResizeObserver(([e]) => (room.value = { width: e!.contentRect.width, height: e!.contentRect.height }));
onMounted(() => watcher.observe(all.value!));
onBeforeUnmount(() => watcher.disconnect());

const below = computed(() => room.value.width < 860);
const whole = computed(() => (below.value ? room.value.height : room.value.width));
const limits = computed(() => (below.value ? { min: Math.min(120, whole.value * 0.3), max: whole.value * 0.75 } : { min: 280, max: Math.max(280, whole.value * 0.6) }));
const standard = computed(() => (below.value ? whole.value * 0.45 : 360));
/** What somebody made it, beside and below. */
const chosen = ref<{ beside?: number; below?: number }>({});
const side = computed(() => (below.value ? "below" : "beside"));
const size = computed({
  get: () => Math.max(limits.value.min, Math.min(limits.value.max, chosen.value[side.value] ?? standard.value)),
  set: (px) => (chosen.value[side.value] = px),
});
</script>

<template>
  <div ref="all" :class="['flex', below && 'flex-col']">
    <div class="min-h-0 min-w-0 flex-1"><slot /></div>
    <template v-if="open">
      <PaneDivider v-model="size" :below="below" label="Resize the inspector" :min="limits.min" :max="limits.max" :room="whole" controls="kit-inspector" @reset="chosen[side] = undefined" />
      <aside id="kit-inspector" aria-label="Inspector" class="shrink-0 overflow-hidden" :style="below ? { height: `${size}px` } : { width: `${size}px` }"><InspectorPane :state="state" /></aside>
    </template>
  </div>
</template>
