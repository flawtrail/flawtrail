<script setup lang="ts">
import { pageDimensions } from "@flawtrail/core";
import { PagedDocument, type PaginateResult } from "@flawtrail/renderer";
import { Button, Notice, Tooltip } from "@flawtrail/ui";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import type { ReportAnswer } from "./api";
import { contextOf } from "./kit";

// The report on real pages. A change in the theme leaves the reader where they are.
const props = defineProps<{ answer: ReportAnswer }>();

const ctx = computed(() => contextOf(props.answer));
const paper = computed(() => {
  const { width, height } = pageDimensions(props.answer.report.tokens);
  return { width: (width * 96) / 25.4, height: (height * 96) / 25.4 };
});

const scroller = useTemplateRef<HTMLElement>("scroller");
const room = ref(0);
const watcher = new ResizeObserver(([e]) => (room.value = e!.contentRect.width));
onMounted(() => watcher.observe(scroller.value!));
onBeforeUnmount(() => watcher.disconnect());

/** A share of the real size, or as wide as there is room. */
const zoom = ref<number | "fit">("fit");
const glance = ref(false);
const GLANCE = 168;
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2];
const fit = computed(() => Math.max(0.2, Math.min(1.25, (room.value - 32) / paper.value.width)));
const scale = computed(() => (zoom.value === "fit" ? fit.value : zoom.value));
const shownScale = computed(() => (glance.value ? GLANCE / paper.value.width : scale.value));
const next = (up: boolean) => (up ? STEPS.find((s) => s > scale.value + 0.01) : STEPS.findLast((s) => s < scale.value - 0.01));

const pages = ref(0);
const page = ref(1);
const failed = ref("");
const list = () => Array.from(scroller.value?.querySelectorAll<HTMLElement>(".sk-paged > .sk-page") ?? []);

/** The page in the middle of what can be seen. */
function look() {
  if (glance.value || !scroller.value) return;
  const { top, height } = scroller.value.getBoundingClientRect();
  const all = list();
  const i = all.findIndex((p) => p.getBoundingClientRect().bottom > top + height / 2);
  page.value = i < 0 ? Math.max(1, all.length) : i + 1;
}
let waiting = 0;
const scrolled = () => {
  cancelAnimationFrame(waiting);
  waiting = requestAnimationFrame(look);
};

async function goTo(n: number) {
  glance.value = false;
  await nextTick();
  const at = list()[Math.min(Math.max(1, n), pages.value) - 1];
  if (!at || !scroller.value) return;
  scroller.value.scrollTop += at.getBoundingClientRect().top - scroller.value.getBoundingClientRect().top - 12;
  look();
}
function typed(e: Event) {
  const input = e.target as HTMLInputElement;
  const n = Number(input.value);
  if (Number.isInteger(n) && n > 0) void goTo(n);
  input.value = String(page.value);
}
/** Another size of the same page, and not of whatever comes to lie there. */
async function keepPlace(change: () => void) {
  const n = page.value;
  change();
  await nextTick();
  if (!glance.value) await goTo(n);
}
function links(e: MouseEvent) {
  const to = (e.target as Element).closest("a")?.getAttribute("href");
  if (!to) return;
  e.preventDefault();
  if (to.startsWith("#")) {
    const i = list().findIndex((p) => p.querySelector(`[id="${CSS.escape(decodeURIComponent(to.slice(1)))}"]`));
    if (i >= 0) void goTo(i + 1);
  } else if (/^https?:/.test(to)) window.open(to, "_blank", "noopener,noreferrer");
}

function done(r: PaginateResult) {
  failed.value = "";
  const before = page.value;
  pages.value = r.pages.length;
  // The report can have become shorter.
  if (before > r.pages.length && !glance.value) void goTo(r.pages.length);
  else look();
}
// On paper of another size the same height is another page.
watch([() => paper.value.width, () => paper.value.height], () => void keepPlace(() => {}));
</script>

<template>
  <Teleport to="#kit-tools">
    <div class="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
      <div class="flex items-center gap-1" role="group" aria-label="Page">
        <Button size="xs" variant="ghost" square icon="chevron-left" aria-label="Previous page" :disabled="page < 2" @click="goTo(page - 1)" />
        <label class="flex items-center gap-1.5 text-sm tabular-nums text-muted">
          <input class="sk-input h-7 w-12 px-1.5 text-center" inputmode="numeric" :value="page" aria-label="Go to page" @change="typed" @focus="($event.target as HTMLInputElement).select()" />
          <span>of {{ pages }}</span>
        </label>
        <Button size="xs" variant="ghost" square icon="chevron-right" aria-label="Next page" :disabled="page >= pages" @click="goTo(page + 1)" />
      </div>
      <div class="flex items-center gap-1" role="group" aria-label="Size">
        <Button size="xs" variant="ghost" square icon="minus" aria-label="Smaller" :disabled="glance || !next(false)" @click="keepPlace(() => (zoom = next(false)!))" />
        <Tooltip content="As wide as there is room">
          <Button size="xs" variant="ghost" class="w-14 tabular-nums" :aria-label="`${Math.round(scale * 100)}%. Fit to the window`" :disabled="glance" @click="keepPlace(() => (zoom = 'fit'))">{{ Math.round(scale * 100) }}%</Button>
        </Tooltip>
        <Button size="xs" variant="ghost" square icon="plus" aria-label="Larger" :disabled="glance || !next(true)" @click="keepPlace(() => (zoom = next(true)!))" />
      </div>
      <Button size="xs" :variant="glance ? 'primary' : 'secondary'" icon="layout-grid" :pressed="glance" @click="keepPlace(() => (glance = !glance))">All pages</Button>
    </div>
  </Teleport>

  <div class="flex h-full flex-col">
    <Notice v-if="failed" tone="danger" class="m-3" role="alert"><p>{{ failed }}</p></Notice>
    <p role="status" class="sr-only">{{ pages ? `${pages} pages` : "" }}</p>
    <div
      ref="scroller"
      class="relative min-h-0 flex-1 overflow-auto bg-sunken dark:bg-bg"
      tabindex="0"
      role="region"
      aria-label="The report"
      @scroll.passive="scrolled"
    >
      <div
        :class="glance ? 'kit-glance' : 'kit-pages'"
        :style="{ '--kit-scale': shownScale, '--kit-w': `${GLANCE}px`, '--kit-h': `${(GLANCE * paper.height) / paper.width}px` }"
        class="relative min-w-fit"
        @click="links"
      >
        <div :inert="glance"><PagedDocument :doc="answer.report.content" :ctx="ctx" :debounce="0" live @paginated="done" @error="(e) => (failed = String((e as Error)?.message ?? e))" /></div>
        <ol v-if="glance" class="kit-glance-buttons">
          <li v-for="n in pages" :key="n"><button type="button" :aria-current="n === page ? 'page' : undefined" @click.stop="goTo(n)"><span><span class="sr-only">Page </span>{{ n }}</span></button></li>
        </ol>
      </div>
    </div>
  </div>
</template>

<style>
.kit-glance .sk-page {
  zoom: var(--kit-scale);
  box-shadow: 0 1px 3px rgb(16 24 28 / 0.18);
}
</style>
