<script setup lang="ts">
import { computed, getCurrentInstance, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { docOutline, type DocNode } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { themeFontLoads } from "../theme-css";
import { DocumentBlocks } from "./blocks";
import CoverPage from "./CoverPage.vue";
import DocumentRoot from "./DocumentRoot.vue";
import TocList from "./TocList.vue";
import { BLOCK_PLACE, KeptPages, documentParts, paginate, waitForFonts, type PaginateResult } from "./paginate";
import { hasTemplate, pageTemplates, renderThemeDocument, themeErrorText, type BlockPlaces } from "../theme/engine";
import { customErrorVNode } from "../custom/runtime";

// A document laid out on real pages: cover, contents, body, header/footer,
// page numbers. A theme with its own "document" template decides which pages
// there are; otherwise the built-in layout does. Used by the live print preview and by the print route the
// PDF worker opens.

const props = withDefaults(
  defineProps<{
    doc: DocNode | null;
    ctx: RenderContext;
    debounce?: number;
    /**
     * For a document of any length that somebody reads or edits: pages show as soon as they
     * are ready, a change makes only its own pages again, and those out of sight aren't drawn.
     * The pages stay this component's: who looks at them mustn't change them.
     */
    live?: boolean;
  }>(),
  { debounce: 150 },
);
const emit = defineEmits<{
  /** Every page is there. */
  paginated: [result: PaginateResult & { ms: number }];
  /** These pages are new on the screen, which hasn't been drawn yet. */
  shown: [pages: HTMLElement[]];
  error: [err: unknown];
}>();

const rootComp = ref<InstanceType<typeof DocumentRoot> | null>(null);
const source = ref<HTMLElement | null>(null);
const host = ref<HTMLElement | null>(null);
const pageCount = ref(0);
const busy = ref(false);

const showToc = computed(() => props.ctx.tokens.toc.enabled && docOutline(props.doc, props.ctx.tokens.toc.depth).length > 0);

// The source has every page and part, with places for the blocks of the document.
const places: BlockPlaces = ([from, to]) => {
  const end = Math.min(to, props.doc?.content?.length ?? 0);
  return Array.from({ length: Math.max(0, end - from) }, (_, i) => h("div", { key: from + i, [BLOCK_PLACE]: from + i }));
};
const AllBlocks = () => places([0, Infinity]);

const themed = computed(() => hasTemplate(props.ctx, "document"));
let themeError: unknown = null;
// A mistake in the template shows on a page of its own in the preview; a PDF
// isn't made from a broken theme.
const ThemeDocument = () => {
  themeError = null;
  try {
    return renderThemeDocument(props.ctx, props.doc, places);
  } catch (err) {
    themeError = err;
    return h("div", { class: "sk-page", "data-sheet": "page" }, [h("div", { class: "sk-page-body" }, [customErrorVNode(themeErrorText(err))])]);
  }
};

const blocks = new DocumentBlocks(getCurrentInstance()?.appContext ?? null);
const kept = new KeptPages();
let timer: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
let disposed = false;

/** Changes no more than it has to: a page that stays keeps its place on the screen. */
function show(pages: HTMLElement[], all = true) {
  const el = host.value;
  if (!el) return;
  const list = new Set(pages);
  if (!all) for (const old of Array.from(el.children).slice(pages.length)) list.add(old as HTMLElement);
  const fresh = pages.filter((p) => p.parentElement !== el);
  let at = el.firstElementChild;
  for (const page of list) {
    while (at && at !== page && !list.has(at as HTMLElement)) {
      const gone = at;
      at = at.nextElementSibling;
      gone.remove();
    }
    if (at === page) at = at.nextElementSibling;
    else el.insertBefore(page, at);
  }
  while (at) {
    const gone = at;
    at = at.nextElementSibling;
    gone.remove();
  }
  if (fresh.length) emit("shown", fresh);
}

async function run() {
  const gen = ++generation;
  const old = () => gen !== generation || disposed;
  busy.value = true;
  try {
    await nextTick();
    await waitForFonts(themeFontLoads(props.ctx.tokens));
    if (old() || !source.value || !host.value) return;
    const { ctx, doc } = props;
    const print = ctx.mode === "print";
    const rootEl = source.value.closest(".sk-doc") as HTMLElement;
    const fail = (message: string | undefined) => {
      if (print && message) throw new Error(message);
    };
    fail(themeError ? themeErrorText(themeError) : source.value.querySelector<HTMLElement>("[data-theme-error]")?.dataset.themeError);
    const t0 = performance.now();
    blocks.open(doc);
    const result = await paginate({
      ctx,
      root: rootEl,
      parts: documentParts(source.value.cloneNode(true) as HTMLElement),
      block: async (at) => {
        const el = await blocks.get(at, ctx);
        fail(el?.querySelector<HTMLElement>("[data-theme-error]")?.dataset.themeError);
        return el;
      },
      furniture: ctx.tokens.code ? pageTemplates(ctx, doc) : undefined,
      dropped: print ? undefined : old,
      live: props.live ? { kept, doc, show } : undefined,
    });
    if (!result || old()) return;
    blocks.tidy();
    if (!props.live) show(result.pages);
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
  blocks.clear();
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
        <div class="sk-prose" data-flow-src="body"><AllBlocks /></div>
      </template>
    </div>
  </DocumentRoot>
</template>
