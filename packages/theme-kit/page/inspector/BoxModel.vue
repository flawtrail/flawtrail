<script setup lang="ts">
import { computed } from "vue";
import { inMm, inPx, type Layout, type Sides } from "../../src/inspection";

// Margin, border and padding around the content, as browsers draw it for people who write CSS.
const props = defineProps<{ layout: Layout; unit: "mm" | "px" }>();
const n = (px: number) => (props.unit === "mm" ? inMm(px) : inPx(px));
const content = computed(() => {
  const { width, height, border, padding } = props.layout;
  return `${n(Math.max(0, width - border.left - border.right - padding.left - padding.right))} × ${n(Math.max(0, height - border.top - border.bottom - padding.top - padding.bottom))}`;
});
const rings = ["margin", "border", "padding"] as const;
const says = (name: string, s: Sides) => `${name}: ${n(s.top)} above, ${n(s.right)} right, ${n(s.bottom)} below, ${n(s.left)} left`;
</script>

<template>
  <div>
    <p class="sr-only">In {{ unit }}. {{ rings.map((r) => says(r, layout[r])).join(". ") }}. content: {{ content }}</p>
    <div aria-hidden="true" class="kit-box kit-box-margin">
      <span class="kit-box-name">margin</span><i>{{ n(layout.margin.top) }}</i><i>{{ n(layout.margin.left) }}</i>
      <div class="kit-box kit-box-border">
        <span class="kit-box-name">border</span><i>{{ n(layout.border.top) }}</i><i>{{ n(layout.border.left) }}</i>
        <div class="kit-box kit-box-padding">
          <span class="kit-box-name">padding</span><i>{{ n(layout.padding.top) }}</i><i>{{ n(layout.padding.left) }}</i>
          <div class="kit-box-content">{{ content }}</div>
          <i>{{ n(layout.padding.right) }}</i><i>{{ n(layout.padding.bottom) }}</i>
        </div>
        <i>{{ n(layout.border.right) }}</i><i>{{ n(layout.border.bottom) }}</i>
      </div>
      <i>{{ n(layout.margin.right) }}</i><i>{{ n(layout.margin.bottom) }}</i>
    </div>
  </div>
</template>

<style>
/* Top, left, what is in it, right, bottom: in the order they stand in the page. */
.kit-box {
  position: relative;
  display: grid;
  grid-template-columns: minmax(1.25rem, auto) 1fr minmax(1.25rem, auto);
  align-items: center;
  border: 1px solid var(--sk-edge);
  border-radius: 3px;
  text-align: center;
  font-size: 0.6875rem;
  line-height: 1.375rem;
  color: var(--sk-ink-2);
  font-variant-numeric: tabular-nums;
}
.kit-box > i {
  padding: 0 0.1875rem;
  font-style: normal;
}
.kit-box > i:first-of-type,
.kit-box > i:last-of-type {
  grid-column: 1 / -1;
}
.kit-box-margin,
.kit-box-padding {
  border-style: dashed;
}
.kit-box-border {
  background: var(--sk-hover);
}
.kit-box-padding {
  background: var(--sk-accent-soft);
}
.kit-box-name {
  position: absolute;
  top: 0;
  left: 0.375rem;
  color: var(--sk-muted);
}
.kit-box-content {
  padding: 0.25rem 0.375rem;
  border: 1px solid var(--sk-accent);
  border-radius: 2px;
  background: var(--sk-panel);
  color: var(--sk-ink);
  font-weight: 600;
  white-space: nowrap;
}
</style>
