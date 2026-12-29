<script setup lang="ts" generic="T extends string">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch, type Component } from "vue";
import { Tabs } from "@ark-ui/vue/tabs";
import Icon from "./Icon.vue";

const props = defineProps<{ /** What they choose between, for screen readers. */ ariaLabel?: string; tabs: { label: string; value: T; icon?: string | Component; count?: number }[]; listClass?: string }>();
const model = defineModel<T>();

// The selected tab carries its own underline (CSS, so it is right before
// hydration and when tabs come and go). When the tabs don't fit, the list
// scrolls sideways: the selected tab is kept in view, and an edge with more
// tabs beyond it fades out.
//
// A label starts where the content under it does. What can be clicked reaches halfway to
// the next one.
//
// What a tab shows is up to the page, so there is no panel for aria-controls to name.
const list = useTemplateRef<{ $el: HTMLElement }>("list");
const more = ref({ left: false, right: false });
function measure() {
  const el = list.value?.$el;
  if (el) more.value = { left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 };
}
function reveal() {
  const el = list.value?.$el;
  const tab = el?.querySelector<HTMLElement>("[data-selected]");
  if (el && tab && el.scrollWidth > el.clientWidth) {
    const pad = 24;
    if (tab.offsetLeft - pad < el.scrollLeft) el.scrollLeft = tab.offsetLeft - pad;
    else if (tab.offsetLeft + tab.offsetWidth + pad > el.scrollLeft + el.clientWidth) el.scrollLeft = tab.offsetLeft + tab.offsetWidth + pad - el.clientWidth;
  }
  measure();
}
watch([model, () => props.tabs.map((t) => `${t.value}${t.count ?? ""}`).join()], () => nextTick(reveal));
let observer: ResizeObserver | undefined;
onMounted(() => {
  reveal();
  observer = new ResizeObserver(measure);
  if (list.value?.$el) observer.observe(list.value.$el);
});
onBeforeUnmount(() => observer?.disconnect());
const fade = computed(() => {
  const { left, right } = more.value;
  if (!left && !right) return undefined;
  const mask = `linear-gradient(to right, ${left ? "transparent, #000 28px" : "#000"}, ${right ? "#000 calc(100% - 28px), transparent" : "#000"})`;
  return { maskImage: mask, WebkitMaskImage: mask };
});
</script>

<template>
  <Tabs.Root :model-value="model" class="flex min-h-0 flex-col" @update:model-value="(v) => (model = v as T)">
    <Tabs.List ref="list" :aria-label="ariaLabel" :class="['relative flex shrink-0 items-center gap-4 overflow-x-auto border-b border-line px-3 [scrollbar-width:none]', listClass]" :style="fade" @scroll.passive="measure">
      <Tabs.Trigger
        v-for="t in tabs"
        :key="t.value"
        :value="t.value"
        :aria-controls="undefined"
        class="relative flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-muted transition-colors before:absolute before:-inset-x-2 before:inset-y-0 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ink after:opacity-0 after:transition-opacity after:duration-200 hover:text-ink data-[selected]:text-ink data-[selected]:after:opacity-100"
      >
        <Icon v-if="t.icon" :name="t.icon" :size="14" />
        {{ t.label }}
        <span v-if="t.count" class="rounded-full bg-hover px-1.5 text-2xs text-muted tabular-nums">{{ t.count }}</span>
      </Tabs.Trigger>
    </Tabs.List>
    <slot />
  </Tabs.Root>
</template>
