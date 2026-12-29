<script setup lang="ts">
import { pageDimensions } from "@flawtrail/core";
import { PagedDocument, type PaginateResult } from "@flawtrail/renderer";
import { Button, Notice, Tooltip } from "@flawtrail/ui";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import type { ReportAnswer } from "./api";
import type { Inspector } from "./inspector/inspector";
import { bring, isIn, rectOf } from "./inspector/measure";
import OutlineLayer from "./inspector/OutlineLayer.vue";
import { useSelecting } from "./inspector/selecting";
import { contextOf } from "./kit";

// The report on real pages. A change in the theme leaves the reader where they are.
const props = defineProps<{ answer: ReportAnswer; inspector: Inspector }>();

const ctx = computed(() => contextOf(props.answer));
const paper = computed(() => {
  const { width, height } = pageDimensions(props.answer.report.tokens);
  return { width: (width * 96) / 25.4, height: (height * 96) / 25.4 };
});

const scroller = useTemplateRef<HTMLElement>("scroller");
const room = ref(0);
const watcher = new ResizeObserver(([e]) => void keepLine(() => (room.value = e!.contentRect.width)));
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
  const i = all.findIndex((p) => rectOf(p).bottom > top + height / 2);
  page.value = i < 0 ? Math.max(1, all.length) : i + 1;
}
let waiting = 0;
const scrolled = () => {
  cancelAnimationFrame(waiting);
  waiting = requestAnimationFrame(() => (look(), (seen = isSeen())));
};

async function goTo(n: number) {
  glance.value = false;
  await nextTick();
  const at = list()[Math.min(Math.max(1, n), pages.value) - 1];
  if (!at || !scroller.value) return;
  scroller.value.scrollTop += rectOf(at).top - scroller.value.getBoundingClientRect().top - 12;
  look();
}
function typed(e: Event) {
  const input = e.target as HTMLInputElement;
  const n = Number(input.value);
  if (Number.isInteger(n) && n > 0) void goTo(n);
  input.value = String(page.value);
}
/** Whether what is selected was in sight before the pages changed. */
let seen = false;
const isSeen = () => !glance.value && isIn(props.inspector.element, scroller.value);
async function show(el: HTMLElement) {
  if (glance.value || !isIn(el, scroller.value)) {
    glance.value = false;
    await nextTick();
    if (scroller.value) bring(el, scroller.value);
    look();
  }
  seen = true;
}
const selecting = useSelecting(props.inspector);

/** Another size of the same page, and not of whatever comes to lie there. */
async function keepPlace(change: () => void) {
  const n = page.value;
  change();
  await nextTick();
  if (!glance.value) await goTo(n);
}
/** The same line in the middle, when the window or the inspector beside it makes the pages larger or smaller. */
async function keepLine(change: () => void) {
  const middle = () => {
    const { top, height } = scroller.value!.getBoundingClientRect();
    return top + height / 2;
  };
  const at = glance.value ? undefined : list().find((p) => rectOf(p).bottom > middle());
  const box = at && rectOf(at);
  const share = box && (middle() - box.top) / (box.bottom - box.top);
  const was = seen;
  change();
  if (!at || share === undefined) return;
  await nextTick();
  if (!at.isConnected || !scroller.value) return;
  const now = rectOf(at);
  scroller.value.scrollTop += now.top + share * (now.bottom - now.top) - middle();
  look();
  if (was && props.inspector.element) void show(props.inspector.element);
}
function links(e: MouseEvent) {
  if (props.inspector.inspecting) return;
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
  const { inspector } = props;
  const was = seen;
  inspector.look({ sheets: r.pages, trace: r.trace ?? null, ctx: ctx.value, show: (el) => void show(el), current: () => list()[page.value - 1], version: props.answer.version });
  if (was && inspector.element) void show(inspector.element);
  // The report can have become shorter.
  else if (before > r.pages.length && !glance.value) void goTo(r.pages.length);
  look();
}
onBeforeUnmount(() => props.inspector.look(null));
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
      data-pages
      v-on="selecting"
      @scroll.passive="scrolled"
    >
      <div
        :class="glance ? 'kit-glance' : 'kit-pages'"
        :style="{ '--kit-scale': shownScale, '--kit-w': `${GLANCE}px`, '--kit-h': `${(GLANCE * paper.height) / paper.width}px` }"
        class="relative min-w-fit"
        :data-inspecting="inspector.inspecting || undefined"
        @click="links"
      >
        <div :inert="glance"><PagedDocument :doc="answer.report.content" :ctx="ctx" :debounce="0" live @paginated="done" @error="(e) => (failed = String((e as Error)?.message ?? e))" /></div>
        <OutlineLayer v-if="inspector.inspecting" :inspector="inspector" :on="inspector.view" :scale="shownScale" />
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
