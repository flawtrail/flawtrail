<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { docOutline, type DocNode } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { themeFontLoads } from "../theme-css";
import CoverPage from "./CoverPage.vue";
import DocumentBody from "./DocumentBody";
import DocumentRoot from "./DocumentRoot.vue";
import TocList from "./TocList.vue";
import { documentParts, paginate, waitForFonts, type PaginateResult } from "./paginate";
import { hasTemplate, pageTemplates, renderThemeDocument, themeErrorText } from "../theme/engine";
import { customErrorVNode } from "../custom/runtime";

// A document laid out on real pages: cover, contents, body, header/footer,
// page numbers. A theme with its own "document" template decides which pages
// there are; otherwise the built-in layout does. Used by the live print preview and by the print route the
// PDF worker opens.

const props = withDefaults(defineProps<{ doc: DocNode | null; ctx: RenderContext; debounce?: number }>(), { debounce: 150 });
const emit = defineEmits<{ paginated: [result: PaginateResult & { ms: number }]; error: [err: unknown] }>();

const rootComp = ref<InstanceType<typeof DocumentRoot> | null>(null);
const source = ref<HTMLElement | null>(null);
const host = ref<HTMLElement | null>(null);
const pageCount = ref(0);
const busy = ref(false);

const showToc = computed(() => props.ctx.tokens.toc.enabled && docOutline(props.doc, props.ctx.tokens.toc.depth).length > 0);

const themed = computed(() => hasTemplate(props.ctx, "document"));
let themeError: unknown = null;
// A mistake in the template shows on a page of its own in the preview; a PDF
// isn't made from a broken theme.
const ThemeDocument = () => {
  themeError = null;
  try {
    return renderThemeDocument(props.ctx, props.doc);
  } catch (err) {
    themeError = err;
    return h("div", { class: "sk-page", "data-sheet": "page" }, [h("div", { class: "sk-page-body" }, [customErrorVNode(themeErrorText(err))])]);
  }
};

let timer: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
let disposed = false;

async function run() {
  const gen = ++generation;
  busy.value = true;
  try {
    await nextTick();
    await waitForFonts(themeFontLoads(props.ctx.tokens));
    if (gen !== generation || disposed || !source.value || !host.value) return;
    const rootEl = source.value.closest(".sk-doc") as HTMLElement;
    const failed = themeError ? themeErrorText(themeError) : source.value.querySelector<HTMLElement>("[data-theme-error]")?.dataset.themeError;
    if (failed && props.ctx.mode === "print") throw new Error(failed);
    const t0 = performance.now();
    const result = await paginate({
      ctx: props.ctx,
      root: rootEl,
      parts: documentParts(source.value),
      furniture: props.ctx.tokens.code ? pageTemplates(props.ctx, props.doc) : undefined,
    });
    if (gen !== generation || disposed || !host.value) return;
    host.value.replaceChildren(...result.pages);
    pageCount.value = result.pages.length;
    emit("paginated", { ...result, ms: Math.round(performance.now() - t0) });
  } catch (err) {
    emit("error", err);
    console.error("[flawtrail] pagination failed", err);
  } finally {
    if (gen === generation) busy.value = false;
  }
}

function schedule(delay = props.debounce) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void run(), delay);
}

watch(() => [props.doc, props.ctx], () => schedule(), { deep: true });
onMounted(() => schedule(0));
onBeforeUnmount(() => {
  disposed = true;
  if (timer) clearTimeout(timer);
});

defineExpose({ refresh: () => schedule(0), pageCount, busy, host });
</script>

<template>
  <DocumentRoot ref="rootComp" :ctx="ctx" class="sk-paged-root">
    <!-- Before its source: a drawing's url(#gradient) takes the first of that id, and draws nothing from a hidden one. -->
    <div ref="host" class="sk-paged" />
    <div ref="source" class="sk-source" hidden>
      <ThemeDocument v-if="themed" />
      <template v-else>
        <CoverPage v-if="ctx.tokens.cover.enabled" :ctx="ctx" data-sheet="cover" />
        <div v-if="showToc" data-flow-src="toc"><TocList :doc="doc" :ctx="ctx" /></div>
        <DocumentBody :doc="doc" :ctx="ctx" id-attr="data-hid" data-flow-src="body" />
      </template>
    </div>
  </DocumentRoot>
</template>
