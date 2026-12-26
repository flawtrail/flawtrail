<script setup lang="ts">
import type { Column, PlacedWidget } from "@flawtrail/core";
import { Button, Icon, Tooltip } from "@flawtrail/ui";

// A widget while the page is arranged: its name, what can be done with it, and
// the top of what it shows. `data-do` is how the page finds a button again
// after the widget moved (HomeEditor.vue).
const props = defineProps<{ widget: PlacedWidget; column: Column; data: HomeData; first?: boolean; last?: boolean; dragged?: boolean }>();
const emit = defineEmits<{ grab: [e: PointerEvent]; step: [by: 1 | -1, from: string]; aside: [from: string]; resize: [half: boolean]; remove: [] }>();
const widgets = useWidgets();
const about = computed(() => widgets.about(props.widget.id));
const wide = computed(() => props.column === "main");

const buttons = computed(() => [
  { do: "up", icon: "arrow-up", label: "Move up", disabled: props.first, press: () => emit("step", -1, "up") },
  { do: "down", icon: "arrow-down", label: "Move down", disabled: props.last, press: () => emit("step", 1, "down") },
  { do: "aside", icon: wide.value ? "arrow-right" : "arrow-left", label: wide.value ? "Move to the narrow column" : "Move to the wide column", class: "max-lg:hidden", press: () => emit("aside", "aside") },
  ...(wide.value ? [{ do: "half", icon: props.widget.half ? "maximize-2" : "minimize-2", label: props.widget.half ? "Make it as wide as the column" : "Make it half as wide", class: "@max-[36rem]/column:hidden", press: () => emit("resize", !props.widget.half) }] : []),
  { do: "remove", icon: "x", label: "Remove", press: () => emit("remove") },
]);
function key(e: KeyboardEvent) {
  const by = { ArrowUp: -1, ArrowDown: 1 }[e.key] as 1 | -1 | undefined;
  if (by) emit("step", by, "grab");
  else if (e.key === (wide.value ? "ArrowRight" : "ArrowLeft")) emit("aside", "grab");
  else return;
  e.preventDefault();
}
</script>

<template>
  <section :aria-label="about.label" :class="['flex min-w-0 flex-col rounded-3xl border border-line-strong bg-sunken p-1.5 transition-opacity', dragged && 'opacity-40']">
    <div class="flex items-center gap-0.5 pb-1.5">
      <button type="button" data-do="grab" class="flex min-h-9 min-w-0 flex-1 cursor-grab touch-none items-center gap-2 rounded-xl px-1.5 text-left text-sm font-medium text-ink-2 select-none hover:bg-hover active:cursor-grabbing max-sm:min-h-11" :aria-label="`Move ${about.label}. Drag it, or use the arrow keys.`" @pointerdown="emit('grab', $event)" @keydown="key">
        <Icon name="grip-vertical" :size="16" class="shrink-0 text-faint" />
        <span class="truncate">{{ about.label }}</span>
      </button>
      <Tooltip v-for="b in buttons" :key="b.do" :content="b.label">
        <Button square size="md" variant="ghost" :icon="b.icon" :data-do="b.do" :disabled="b.disabled" :aria-label="`${b.label}: ${about.label}`" :class="['max-sm:size-11', b.class]" @click="b.press" />
      </Tooltip>
    </div>
    <p v-if="nothingIn(widget.id, data)" class="sk-card p-5 text-sm text-muted">There is nothing in it now. It shows up on your page when there is.</p>
    <!-- Only to look at: nothing in it can be pressed or reached while the page is arranged. -->
    <div v-else inert class="pointer-events-none grid max-h-52 grid-cols-1 overflow-hidden rounded-2xl select-none mask-[linear-gradient(#000_10rem,transparent_13rem)]" aria-hidden="true"><HomeWidget :id="widget.id" :data="data" /></div>
  </section>
</template>
