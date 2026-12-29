<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import { partsOf, nameOf, type Surface } from "./find";
import { sizeOf, type Inspector } from "./inspector";
import { boxOf } from "./measure";

// The outlines lie over the pages and are no part of them. This has to stand in the same
// positioned element as the pages, so that they scroll together.
const props = defineProps<{ inspector: Inspector; on: Surface | null; /** Draws again when it changes. */ scale?: number }>();

interface Outline {
  key: string;
  kind: "selected" | "other" | "hovered";
  label: string;
  size: string;
  right: boolean;
  style: Record<string, string>;
}
const layer = useTemplateRef<HTMLElement>("layer");
const outlines = ref<Outline[]>([]);

function outline(el: HTMLElement, kind: Outline["kind"], key: string): Outline[] {
  const from = layer.value!.getBoundingClientRect();
  const box = boxOf(el);
  const [width, height] = [box.right - box.left, box.bottom - box.top];
  if (!el.isConnected || (!width && !height)) return [];
  const left = box.left - from.left;
  return [{ key, kind, label: kind === "other" ? "" : nameOf(el), size: kind === "other" ? "" : sizeOf(el, props.on), right: left + width / 2 > from.width / 2, style: { left: `${left}px`, top: `${box.top - from.top}px`, width: `${width}px`, height: `${height}px` } }];
}
function draw() {
  if (!layer.value) return;
  const { element, hovered } = props.inspector;
  const parts = element && props.on ? partsOf(element, props.on) : [];
  outlines.value = [
    ...parts.filter((p) => p !== element).flatMap((p, i) => outline(p, "other", `part ${i}`)),
    ...(element ? outline(element, "selected", "selected") : []),
    ...(hovered && hovered !== element ? outline(hovered, "hovered", "hovered") : []),
  ];
}
watch(() => [props.inspector.element, props.inspector.hovered, props.inspector.drawn, props.on, props.scale], draw, { flush: "post" });
const watcher = new ResizeObserver(draw);
onMounted(() => (draw(), watcher.observe(layer.value!)));
onBeforeUnmount(() => watcher.disconnect());
</script>

<template>
  <!-- As in light mode: under it is paper. -->
  <div ref="layer" class="light pointer-events-none absolute inset-0 z-1" aria-hidden="true">
    <div v-for="o in outlines" :key="o.key" class="kit-outline" :data-kind="o.kind" :style="o.style">
      <span v-if="o.label" class="kit-outline-label" :data-right="o.right || undefined"><b>{{ o.label }}</b> {{ o.size }}</span>
    </div>
  </div>
</template>

<style>
.kit-outline {
  position: absolute;
  /* The white line around it is for dark pages. */
  outline: 1px solid rgb(255 255 255 / 0.85);
  outline-offset: 1.5px;
  border: 1.5px solid var(--sk-accent);
  margin: -1.5px;
  box-sizing: content-box;
}
.kit-outline[data-kind="selected"] {
  background: color-mix(in srgb, var(--sk-accent) 8%, transparent);
}
.kit-outline[data-kind="hovered"] {
  border-width: 1px;
  margin: -1px;
  background: color-mix(in srgb, var(--sk-accent) 5%, transparent);
}
.kit-outline[data-kind="other"] {
  border-style: dashed;
}
/* Above the box. When its top edge is out of sight the label stays at the top of what is seen. */
.kit-outline-label {
  position: sticky;
  top: 4px;
  display: block;
  width: max-content;
  max-width: 24rem;
  margin: -24px 0 0 -1px;
  padding: 0 6px;
  overflow: hidden;
  border-radius: 3px;
  background: var(--sk-accent);
  color: var(--sk-accent-ink);
  font: 500 11px/20px var(--font-mono);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kit-outline-label[data-right] {
  margin-left: auto;
  margin-right: -1px;
}
.kit-outline[data-kind="hovered"] .kit-outline-label {
  border: 1px solid var(--sk-accent);
  background: #fff;
  color: var(--sk-accent);
}
@media (forced-colors: active) {
  .kit-outline-label {
    border: 1px solid;
  }
}
</style>
