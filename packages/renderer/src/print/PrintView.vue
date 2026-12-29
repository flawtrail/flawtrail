<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { pageDimensions } from "@flawtrail/core";
import { reportComponents } from "../components/registry";
import { createRenderContext, type RenderContext } from "../context";
import type { PrintedReport } from "../docx";
import type { PaginateResult } from "../layout/paginate";
import PagedDocument from "../layout/PagedDocument.vue";
import { picturesIn, printPictures } from "./pictures";

// A report on real pages and nothing else: what a PDF is made of, in the app and in the theme
// kit. Whoever makes one waits for window.__FLAWTRAIL_READY, or reads why there is none.
const props = defineProps<{
  report: PrintedReport;
  /** Where an upload is. */
  address: (assetId: string) => string;
  /** Each element says which line of the theme it came from (data-from). */
  trace?: boolean;
}>();

const emit = defineEmits<{ /** With `trace`, how the pages came about too. */ paginated: [result: PaginateResult, ctx: RenderContext] }>();

// Before the pages are laid out: some of them have to be drawn again to fit.
const pictures = shallowRef<Map<string, string> | null>(null);
onMounted(async () => (pictures.value = await printPictures(picturesIn(props.report.content, props.report.data), props.address)));

const ctx = computed(() =>
  createRenderContext({
    tokens: props.report.tokens,
    meta: props.report.meta,
    fieldDefs: props.report.fields,
    components: reportComponents(props.report.tokens, props.report.components),
    report: props.report.data,
    versions: props.report.versions,
    todoWords: props.report.todoWords,
    assetUrl: (assetId) => pictures.value?.get(assetId) ?? props.address(assetId),
    mode: "print",
    trace: props.trace,
  }),
);
const paper = computed(() => {
  const { width, height } = pageDimensions(props.report.tokens);
  return `@page { size: ${width}mm ${height}mm; margin: 0; }`;
});

const failed = ref("");
type PrintWindow = Window & { __FLAWTRAIL_READY?: { pages: number }; __FLAWTRAIL_ERROR?: string };
function onPaginated(r: PaginateResult) {
  emit("paginated", r, ctx.value);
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
    <component :is="'style'">{{ paper }}</component>
    <PagedDocument v-if="pictures" :doc="report.content" :ctx="ctx" :debounce="0" @paginated="onPaginated" @error="onError" />
    <p v-if="failed" class="p-8 text-sm text-danger">The report couldn't be laid out: {{ failed }}</p>
  </div>
</template>

<style>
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
