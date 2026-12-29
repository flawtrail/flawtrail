<script setup lang="ts">
import { Segmented } from "@flawtrail/ui";
import { computed, ref } from "vue";
import { inMm, inPx, type Inspection } from "../../src/inspection";
import BoxModel from "./BoxModel.vue";

// How large it is on paper. The size it is shown at doesn't matter.
const props = defineProps<{ it: Inspection }>();
const unit = ref<"mm" | "px">("mm");
const both = (px: number) => ({ mm: `${inMm(px)} mm`, px: `${inPx(px)} px` });
const rows = computed(() => {
  const { layout, page, pages } = props.it;
  const size = { mm: `${inMm(layout.width)} × ${inMm(layout.height)} mm`, px: `${inPx(layout.width)} × ${inPx(layout.height)} px` };
  return [
    { name: "Size", ...size },
    { name: "Display", mm: layout.display, px: layout.position === "static" ? "" : layout.position },
    { name: "Gap", mm: layout.gap ?? "none", px: "" },
    ...(page ? [{ name: "Page", mm: `${page} of ${pages}`, px: "" }] : []),
    ...(layout.below === null ? [] : [layout.below < -0.5 ? { name: "Past the end of the text area", ...both(-layout.below) } : { name: "Space below", ...both(Math.max(0, layout.below)), note: "From its bottom edge to the end of the text area. Other things can stand there.", reach: ((layout.area! - layout.below) / layout.area!) * 100 }]),
    ...(layout.unused === null ? [] : [{ name: "Unused on the page", ...both(layout.unused), note: "Below the last thing on the page." }]),
  ] as { name: string; mm: string; px: string; note?: string; /** How far down the text area it reaches, in percent. */ reach?: number }[];
});
</script>

<template>
  <section aria-label="Layout" class="@container flex min-w-0 flex-col gap-3">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-sm font-semibold">Dimensions</h3>
      <Segmented v-model="unit" size="xs" aria-label="Unit" :options="[{ label: 'mm', value: 'mm' }, { label: 'px', value: 'px' }]" />
    </div>
    <div class="grid gap-x-5 gap-y-3 @[27rem]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <BoxModel :layout="it.layout" :unit="unit" />
      <dl class="min-w-0 text-sm">
        <div v-for="r in rows" :key="r.name" class="grid grid-cols-[minmax(5.5rem,2fr)_3fr] gap-x-3 border-b border-line py-1.5 last:border-b-0">
          <dt class="text-muted">{{ r.name }}</dt>
          <dd class="min-w-0 tabular-nums [overflow-wrap:anywhere]"><span class="mr-1 inline-block">{{ r.mm }}</span>{{ " " }}<span v-if="r.px" class="inline-block text-xs text-muted">{{ r.px }}</span></dd>
          <dd v-if="r.reach !== undefined" aria-hidden="true" class="col-start-2 my-1.5 h-1.5 overflow-hidden rounded-full border border-edge"><div class="h-full bg-accent forced-colors:bg-[Highlight] forced-colors:forced-color-adjust-none" :style="{ width: `${Math.max(0, Math.min(100, r.reach))}%` }" /></dd>
          <dd v-if="r.note" class="col-start-2 text-xs text-muted">{{ r.note }}</dd>
        </div>
      </dl>
    </div>
  </section>
</template>
