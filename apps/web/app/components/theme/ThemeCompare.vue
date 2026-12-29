<script setup lang="ts">
import type { DocNode } from "@flawtrail/core";
import { PagedDocument, type PaginateResult, type RenderContext } from "@flawtrail/renderer";
import { useMediaQuery, useResizeObserver } from "@vueuse/core";
import { Icon, LoadingText, Segmented } from "@flawtrail/ui";

// The same report in two versions of a theme, page beside page, with those that
// look different marked. The slot is for choosing the report. On a phone there
// is room for one of the two at a time.
const props = defineProps<{ doc: DocNode; before: RenderContext; after: RenderContext; beforeLabel: string; afterLabel: string; loading?: boolean }>();

const wide = useMediaQuery("(min-width: 768px)");
const side = ref<Side>("after");
const show = ref<"changed" | "all">("changed");

type Side = "before" | "after";
const sides = shallowRef<Partial<Record<Side, HTMLElement[]>>>({});
const pairs = shallowRef<PagePair[] | null>(null);
const failed = ref(false);
function onPaginated(which: Side, r: PaginateResult) {
  failed.value = false;
  ownIds(r.pages, which);
  sides.value = { ...sides.value, [which]: r.pages };
  const { before, after } = sides.value;
  if (!before || !after) return;
  // Both now: while the page is still opening, the next moment has another width, and lines of another thickness.
  // Those that were left out are shown again for it.
  for (const page of [...before, ...after]) page.style.display = "";
  pairs.value = pairPages(before.map(lookOf), after.map(lookOf));
}
// Another report: what is on the screen until its pages are ready isn't it.
watch(() => props.doc, () => {
  sides.value = {};
  pairs.value = null;
});

const changed = computed(() => pairs.value?.filter((p) => !p.same).length ?? 0);
const rows = computed(() => (pairs.value ?? []).filter((p) => show.value === "all" || !p.same));
const more = computed(() => (sides.value.after?.length ?? 0) - (sides.value.before?.length ?? 0));
const summary = computed(() => {
  if (!pairs.value) return "";
  if (!changed.value) return "No pages change";
  const longer = more.value ? `, and the report gets ${plural(Math.abs(more.value), "page")} ${more.value > 0 ? "longer" : "shorter"}` : "";
  return `${changed.value} of ${plural(pairs.value.length, "page")} ${changed.value === 1 ? "looks" : "look"} different${longer}`;
});
const about = (p: PagePair) => {
  if (p.after === null) return { page: `Page ${p.before! + 1} now`, what: "Removed" };
  if (p.before === null) return { page: `Page ${p.after + 1}`, what: "New page" };
  return { page: p.before === p.after ? `Page ${p.after + 1}` : `Page ${p.after + 1}, now page ${p.before + 1}`, what: p.same ? "" : "Changed" };
};

// The pages are cells of one grid, so those that belong together stay beside each other.
watchEffect(
  () => {
    for (const which of ["before", "after"] as const) {
      sides.value[which]?.forEach((page, n) => {
        const row = rows.value.findIndex((p) => p[which] === n);
        page.style.display = pairs.value && (row < 0 || (!wide.value && which !== side.value)) ? "none" : "";
        page.style.gridRow = String(row * 2 + 2);
        page.style.gridColumn = wide.value && which === "after" ? "2" : "1";
      });
    }
  },
  { flush: "post" },
);

const host = useTemplateRef<HTMLElement>("host");
const width = ref(0);
useResizeObserver(host, (e) => (width.value = e[0]?.contentRect.width ?? 0));
const GAP = 20;
const MM = { A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] } as Record<string, [number, number]>;
const scale = computed(() => {
  const widths = [props.before, props.after].map(({ tokens: { page } }) => (MM[page.size] ?? MM.A4!)[page.orientation === "landscape" ? 1 : 0]);
  return Math.min(1, Math.max(0.2, (wide.value ? (width.value - GAP) / 2 : width.value) / ((Math.max(...widths) / 25.4) * 96)));
});
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" aria-label="What changes on the pages">
    <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-panel px-3 py-2 text-sm">
      <slot />
      <p role="status" class="min-w-0 text-ink-2">{{ summary }}</p>
      <div class="flex flex-wrap items-center gap-2 md:ml-auto">
        <Segmented v-if="!wide" v-model="side" size="xs" aria-label="Version" :options="[{ label: 'Current', value: 'before' }, { label: 'Draft', value: 'after' }]" />
        <Segmented v-if="changed" v-model="show" size="xs" aria-label="Pages" :options="[{ label: 'Changed pages', value: 'changed' }, { label: 'All pages', value: 'all' }]" />
      </div>
    </div>
    <div class="sk-scroll min-h-0 flex-1 overflow-y-auto bg-sunken" tabindex="0" aria-label="Pages">
      <div class="mx-auto max-w-[1640px] px-3 pb-16 sm:px-6">
        <div v-if="wide" class="sticky top-0 z-10 -mx-1 grid grid-cols-2 gap-5 bg-sunken px-1 py-2.5 text-center text-xs font-medium text-ink-2">
          <p>{{ beforeLabel }}</p>
          <p>{{ afterLabel }}</p>
        </div>
        <p v-if="failed" role="alert" class="py-16 text-center text-sm text-muted">The preview couldn't be loaded.</p>
        <LoadingText v-else-if="!pairs || loading" class="py-16 text-center">Loading the pages…</LoadingText>
        <p v-else-if="!changed" class="py-10 text-center text-sm text-muted">The report looks the same in both versions.</p>
        <div ref="host" :class="['sk-preview sk-preview-pages sk-compare', (!pairs || loading || failed) && 'h-0 overflow-hidden opacity-0']" :style="{ '--sk-preview-scale': scale, 'columnGap': `${GAP}px` }">
          <p v-for="(p, i) in rows" :key="`${p.before}-${p.after}`" :style="{ gridRow: i * 2 + 1 }" class="col-span-full flex items-center justify-center gap-2 pt-5 pb-2 text-xs text-muted">
            {{ about(p).page }}
            <span v-if="about(p).what" class="inline-flex items-center gap-1 font-medium text-accent"><Icon name="eye" :size="13" />{{ about(p).what }}</span>
          </p>
          <!-- Pictures of pages: nothing in them can be used. -->
          <div v-if="width" class="contents" inert>
            <PagedDocument :doc="doc" :ctx="before" @paginated="onPaginated('before', $event)" @error="failed = true" />
            <PagedDocument :doc="doc" :ctx="after" @paginated="onPaginated('after', $event)" @error="failed = true" />
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
