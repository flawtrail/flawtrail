<script setup lang="ts">
import { pageDimensions, type DocNode, type DocumentMeta, type FieldDefinition, type ReportData, type ThemeTokens } from "@flawtrail/core";
import { BUILTIN_COMPONENTS, PagedDocument, createRenderContext, type VersionEntry } from "@flawtrail/renderer";
import { buildComponentRegistry, type CustomComponentSource } from "@flawtrail/renderer/custom";
import { reportTexts } from "@flawtrail/renderer/texts";

// The print view: an engagement's report on real pages and nothing else.
// ?v=<n> is a delivered version exactly as it was delivered; without it, the
// live report (?drafts=1 adds findings still in QA), or the letter for the
// customer (?letter=1). The PDF worker opens it
// with a short-lived print token (?pt=) and waits for window.__FLAWTRAIL_READY;
// people can open it too and use the browser's print.

definePageMeta({ layout: false });

const route = useRoute();
const id = String(route.params.id);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const pt = str(route.query.pt);
const v = str(route.query.v);
const drafts = str(route.query.drafts) === "1";
const letter = str(route.query.letter) === "1";

interface PrintData {
  content: DocNode;
  meta: DocumentMeta;
  data: ReportData;
  tokens: ThemeTokens;
  components: CustomComponentSource[];
  fields: FieldDefinition[];
  versions: VersionEntry[];
  /** What to highlight as unfinished; nothing in a delivered version. */
  todoWords?: string[];
}
const headers = import.meta.server ? useRequestHeaders(["cookie"]) : undefined;
const { data, error } = await useFetch<PrintData>(`/api/print/${id}`, {
  query: { pt: pt || undefined, v: v || undefined, drafts: drafts ? "1" : undefined, letter: letter ? "1" : undefined },
  headers,
});
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 500, statusMessage: error.value.statusMessage, fatal: true });
await reportTexts(data.value!.meta.language);

// Before the pages are laid out: some of them have to be drawn again to fit.
const address = (assetId: string) => `/api/assets/${encodeURIComponent(assetId)}${pt ? `?pt=${encodeURIComponent(pt)}` : ""}`;
const pictures = shallowRef<Map<string, string> | null>(null);
onMounted(async () => (pictures.value = await printPictures(picturesIn(data.value!.content, data.value!.data), address)));

const ctx = computed(() =>
  createRenderContext({
    tokens: data.value!.tokens,
    meta: data.value!.meta,
    fieldDefs: data.value!.fields,
    components: buildComponentRegistry(BUILTIN_COMPONENTS, data.value!.components),
    report: data.value!.data,
    versions: data.value!.versions,
    todoWords: data.value!.todoWords,
    // Evidence images are read with the same token the page was opened with.
    assetUrl: (assetId) => pictures.value?.get(assetId) ?? address(assetId),
    mode: "print",
  }),
);
const page = computed(() => pageDimensions(data.value!.tokens));
useHead({
  title: () => [data.value?.meta.reference, data.value?.meta.title].filter(Boolean).join(" ") || "Report",
  htmlAttrs: { class: "sk-print-root", lang: () => data.value!.meta.language },
  style: [{ innerHTML: () => `@page { size: ${page.value.width}mm ${page.value.height}mm; margin: 0; }` }],
});

const failed = ref("");
type PrintWindow = Window & { __FLAWTRAIL_READY?: { pages: number }; __FLAWTRAIL_ERROR?: string };
function onPaginated(r: { pages: HTMLElement[] }) {
  // Every image (evidence screenshots, logos) must be decoded before the PDF is taken.
  const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(".sk-paged img"));
  void Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : i.decode().catch(() => undefined)))).then(() => {
    (window as PrintWindow).__FLAWTRAIL_READY = { pages: r.pages.length };
  });
}
function onError(e: unknown) {
  failed.value = String((e as Error)?.message ?? e);
  (window as PrintWindow).__FLAWTRAIL_ERROR = failed.value;
}
</script>

<template>
  <div class="sk-print">
    <ClientOnly>
      <PagedDocument v-if="pictures" :doc="data!.content" :ctx="ctx" :debounce="0" @paginated="onPaginated" @error="onError" />
    </ClientOnly>
    <p v-if="failed" class="p-8 text-sm text-danger">The report couldn't be laid out: {{ failed }}</p>
  </div>
</template>

<style>
/* Development overlays never belong in a printed page. */
html.sk-print-root nuxt-error-overlay-badge,
html.sk-print-root nuxt-error-overlay,
html.sk-print-root nuxt-devtools-frame,
html.sk-print-root #nuxt-devtools-container {
  display: none !important;
}
html.sk-print-root,
html.sk-print-root body {
  background: #e9ecec;
  color-scheme: light;
}
.sk-print .sk-paged {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  padding: 24px 0;
}
.sk-print .sk-page {
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
}
@media print {
  html.sk-print-root,
  html.sk-print-root body {
    background: none;
  }
  .sk-print .sk-paged {
    display: block;
    padding: 0;
  }
  .sk-print .sk-page {
    box-shadow: none;
  }
}
</style>
