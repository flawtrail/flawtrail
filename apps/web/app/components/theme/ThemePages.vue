<script setup lang="ts">
import { SAMPLE_BRIEF, SAMPLE_DOCUMENT, SAMPLE_META, parseThemeTokens, sampleReport } from "@flawtrail/core";
import { BUILTIN_COMPONENTS, PagedDocument, createRenderContext, type PaginateResult } from "@flawtrail/renderer";
import { buildComponentRegistry } from "@flawtrail/renderer/custom";
import { useResizeObserver } from "@vueuse/core";

// The sample report in a theme that isn't stored here, on real pages. Its
// pictures, fonts and components come along in `look`. `brief` shows the cover
// and one page beside each other; otherwise every page, one below the other.
const props = defineProps<{ look: ThemeLook; brief?: boolean }>();

const tokens = computed(() => parseThemeTokens(props.look.tokens));
const ctx = computed(() =>
  createRenderContext({
    tokens: tokens.value,
    meta: { ...SAMPLE_META, status: "final" },
    report: sampleReport(tokens.value),
    components: buildComponentRegistry(BUILTIN_COMPONENTS, props.look.components),
    assetUrl: (id) => props.look.assets[id] ?? "",
    mode: "preview",
  }),
);

const host = useTemplateRef<HTMLElement>("host");
const width = ref(0);
useResizeObserver(host, (e) => (width.value = e[0]?.contentRect.width ?? 0));
const MM = { A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] } as Record<string, [number, number]>;
const pageWidth = computed(() => {
  const [w, h] = MM[tokens.value.page.size] ?? MM.A4!;
  return ((tokens.value.page.orientation === "landscape" ? h : w) / 25.4) * 96;
});
const scale = computed(() => (props.brief ? Math.max(0.1, (width.value - 12) / 2 / pageWidth.value) : Math.min(1, Math.max(0.25, width.value / pageWidth.value))));

const state = ref<"busy" | "done" | "failed">("busy");
function onPaginated(r: PaginateResult) {
  state.value = "done";
  if (!props.brief) return;
  const first = r.pages[0];
  const second = r.pages.find((p) => p !== first && p.querySelector(".sk-sev, table")) ?? r.pages[1];
  for (const p of r.pages) p.style.display = p === first || p === second ? "" : "none";
}
</script>

<template>
  <div ref="host" class="sk-preview sk-preview-pages relative" :class="brief && 'sk-theme-brief'" :style="{ '--sk-preview-scale': scale }" :aria-busy="state === 'busy'">
    <!-- A picture of a page: nothing in it can be used. -->
    <div inert :class="['transition-opacity duration-200', state === 'busy' && 'opacity-0']">
      <PagedDocument v-if="width" :doc="brief ? SAMPLE_BRIEF : SAMPLE_DOCUMENT" :ctx="ctx" :debounce="0" @paginated="onPaginated" @error="state = 'failed'" />
    </div>
    <div v-if="state === 'busy'" class="absolute inset-x-0 top-0 flex justify-center gap-3" aria-hidden="true">
      <span v-for="n in brief ? 2 : 1" :key="n" class="aspect-[210/297] flex-1 bg-white/80 dark:bg-white/20" />
    </div>
    <p v-else-if="state === 'failed'" class="absolute inset-0 grid place-items-center text-sm text-muted">The preview couldn't be loaded.</p>
  </div>
</template>
