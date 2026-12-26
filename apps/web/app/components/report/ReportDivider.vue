<script setup lang="ts">
import { Icon, Tooltip } from "@flawtrail/ui";

// The edge between the text and the pages. Drag it, or move it with the arrow
// keys; a double click gives back the standard width.
const props = defineProps<{ min: number; max: number; room: number; controls: string }>();
const emit = defineEmits<{ reset: [] }>();
/** How wide the pages are, in pixels. */
const width = defineModel<number>({ required: true });

const STEP = 24;
const percent = (px: number) => Math.round((px / props.room) * 100);
const set = (px: number) => (width.value = Math.max(props.min, Math.min(props.max, px)));

let from: { x: number; width: number } | null = null;
function grab(e: PointerEvent) {
  if (e.button) return;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  from = { x: e.clientX, width: width.value };
}
function drag(e: PointerEvent) {
  if (from) set(from.width + from.x - e.clientX);
}
function onKey(e: KeyboardEvent) {
  const to = { ArrowLeft: width.value + STEP, ArrowRight: width.value - STEP, Home: props.min, End: props.max }[e.key];
  if (to === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  set(to);
}
</script>

<template>
  <Tooltip content="Drag to resize, double-click to reset" placement="left">
    <!-- A press on it leaves the cursor where it is in the text. -->
    <div
      role="separator"
      tabindex="0"
      aria-label="Resize page preview"
      aria-orientation="vertical"
      :aria-controls="controls"
      :aria-valuenow="percent(width)"
      :aria-valuemin="percent(min)"
      :aria-valuemax="percent(max)"
      class="group flex w-3 shrink-0 cursor-col-resize touch-none select-none items-center justify-center border-x border-line bg-panel transition-colors hover:bg-accent-soft focus-visible:bg-accent-soft"
      @mousedown.prevent
      @pointerdown="grab"
      @pointermove="drag"
      @lostpointercapture="from = null"
      @dblclick="emit('reset')"
      @keydown="onKey"
    >
      <span class="flex h-11 w-full items-center justify-center rounded-sm bg-active text-ink-2 transition-colors group-hover:bg-accent group-hover:text-accent-ink group-focus-visible:bg-accent group-focus-visible:text-accent-ink">
        <Icon name="grip-vertical" :size="14" class="shrink-0" />
      </span>
    </div>
  </Tooltip>
</template>
