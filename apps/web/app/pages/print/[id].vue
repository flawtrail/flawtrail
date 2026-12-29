<script setup lang="ts">
import { PrintView } from "@flawtrail/renderer";
import type { PrintedReport } from "@flawtrail/renderer/docx";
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
// Not an engagement but the draft of a theme, with a made-up report.
const theme = str(route.query.theme) === "1";

const headers = import.meta.server ? useRequestHeaders(["cookie"]) : undefined;
const { data, error } = await useFetch<PrintedReport>(theme ? `/api/print/theme/${id}` : `/api/print/${id}`, {
  query: theme ? { pt, findings: str(route.query.findings) } : { pt: pt || undefined, v: v || undefined, drafts: drafts ? "1" : undefined, letter: letter ? "1" : undefined },
  headers,
});
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 500, statusMessage: error.value.statusMessage, fatal: true });
await reportTexts(data.value!.meta.language);

// Evidence images are read with the same token the page was opened with.
const address = (assetId: string) => `/api/assets/${encodeURIComponent(assetId)}${pt ? `?pt=${encodeURIComponent(pt)}` : ""}`;
useHead({
  title: () => [data.value?.meta.reference, data.value?.meta.title].filter(Boolean).join(" ") || "Report",
  htmlAttrs: { class: "sk-print-root", lang: () => data.value!.meta.language },
});
</script>

<template>
  <PrintView :report="data!" :address="address" />
</template>

<style>
/* Development overlays never belong in a printed page. */
html.sk-print-root nuxt-error-overlay-badge,
html.sk-print-root nuxt-error-overlay,
html.sk-print-root nuxt-devtools-frame,
html.sk-print-root #nuxt-devtools-container {
  display: none !important;
}
</style>
