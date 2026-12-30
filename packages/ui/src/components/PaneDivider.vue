<script setup lang="ts">
import { computed } from "vue";
import { $t } from "@flawtrail/i18n/say";
import Icon from "./Icon.vue";
import Tooltip from "./Tooltip.vue";

// The edge between two parts of a page, for the one at its right or below it. Drag it, or move
// it with the arrow keys; a double click gives back the standard size.
const props = withDefaults(
  defineProps<{
    /** What it changes, for screen readers: "Resize page preview". */
    label: string;
    min: number;
    max: number;
    /** What both parts have together, in pixels. */
    room: number;
    /** The id of the part that it changes. */
    controls: string;
    /** That part is below it, and not at its right. */
    below?: boolean;
  }>(),
  { below: false },
);
const emit = defineEmits<{ reset: [] }>();
/** How wide or tall the part is, in pixels. */
const size = defineModel<number>({ required: true });

const STEP = 24;
const percent = (px: number) => Math.round((px / props.room) * 100);
const set = (px: number) => (size.value = Math.max(props.min, Math.min(props.max, px)));
const at = (e: PointerEvent) => (props.below ? e.clientY : e.clientX);
const keys = computed(() => (props.below ? { more: "ArrowUp", less: "ArrowDown" } : { more: "ArrowLeft", less: "ArrowRight" }));

let from: { at: number; size: number } | null = null;
function grab(e: PointerEvent) {
  if (e.button) return;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  from = { at: at(e), size: size.value };
}
function drag(e: PointerEvent) {
  if (from) set(from.size + from.at - at(e));
}
function onKey(e: KeyboardEvent) {
  const to = { [keys.value.more]: size.value + STEP, [keys.value.less]: size.value - STEP, Home: props.min, End: props.max }[e.key];
  if (to === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  set(to);
}
</script>

<template>
  <Tooltip :content="$t('ui.divider')" :placement="below ? 'top' : 'left'">
    <!-- A press on it leaves the cursor where it is in the text. -->
    <div
      role="separator"
      tabindex="0"
      :aria-label="label"
      :aria-orientation="below ? 'horizontal' : 'vertical'"
      :aria-controls="controls"
      :aria-valuenow="percent(size)"
      :aria-valuemin="percent(min)"
      :aria-valuemax="percent(max)"
      :class="['group flex shrink-0 touch-none select-none items-center justify-center border-line bg-panel transition-colors hover:bg-accent-soft focus-visible:bg-accent-soft', below ? 'h-3 cursor-row-resize border-y' : 'w-3 cursor-col-resize border-x']"
      @mousedown.prevent
      @pointerdown="grab"
      @pointermove="drag"
      @lostpointercapture="from = null"
      @dblclick="emit('reset')"
      @keydown="onKey"
    >
      <span :class="['flex items-center justify-center rounded-sm bg-active text-ink-2 transition-colors group-hover:bg-accent group-hover:text-accent-ink group-focus-visible:bg-accent group-focus-visible:text-accent-ink', below ? 'h-full w-11' : 'h-11 w-full']">
        <Icon name="grip-vertical" :size="14" :class="['shrink-0', below && 'rotate-90']" />
      </span>
    </div>
  </Tooltip>
</template>
