<script setup lang="ts">
import { pageDimensions, type DocNode, type DocumentMeta, type FieldDefinition, type ReportData, type ThemeTokens } from "@flawtrail/core";
import { BUILTIN_COMPONENTS, PagedDocument, createRenderContext, type PaginateResult, type VersionEntry } from "@flawtrail/renderer";
import { buildComponentRegistry, type CustomComponentSource } from "@flawtrail/renderer/custom";
import { Button, EmptyState, Icon, Spinner } from "@flawtrail/ui";
import { useResizeObserver } from "@vueuse/core";

// The report as system owners get it: the versions the team delivered, each
// exactly as it was delivered, and its PDF. Never the working draft.

const { engagement } = useEngagement();
const id = computed(() => engagement.value.id);
const versions = computed(() => engagement.value.reports);
const route = useRoute();
const router = useRouter();
const selected = computed(() => {
  const n = Number(route.query.v);
  return versions.value.find((v) => v.number === n) ?? versions.value[0] ?? null;
});
function pick(n: number) {
  void router.replace({ query: { ...route.query, v: n === versions.value[0]?.number ? undefined : String(n) } });
}

interface PrintData {
  content: DocNode;
  meta: DocumentMeta;
  data: ReportData;
  tokens: ThemeTokens;
  components: CustomComponentSource[];
  fields: FieldDefinition[];
  versions: VersionEntry[];
  pictures?: PictureSizes;
}
const doc = shallowRef<PrintData | null>(null);
const loading = ref(false);
const failed = ref("");
async function load(n: number | undefined) {
  doc.value = null;
  failed.value = "";
  if (!n) return;
  loading.value = true;
  try {
    doc.value = await $fetch<PrintData>(`/api/print/${id.value}`, { query: { v: n } });
  } catch (e) {
    failed.value = errorMessage(e, "This version couldn't be loaded.");
  } finally {
    loading.value = false;
  }
}
onMounted(() => void load(selected.value?.number));
watch(() => selected.value?.number, (n, old) => n !== old && void load(n));

const nearPictures = useNearPictures(() => doc.value?.pictures);
const ctx = computed(() =>
  doc.value
    ? createRenderContext({
        tokens: doc.value.tokens,
        meta: doc.value.meta,
        fieldDefs: doc.value.fields,
        components: buildComponentRegistry(BUILTIN_COMPONENTS, doc.value.components),
        report: doc.value.data,
        versions: doc.value.versions,
        assetUrl: nearPictures.assetUrl,
        mode: "preview",
      })
    : null,
);

const host = ref<HTMLElement | null>(null);
const scale = ref(0.8);
const pages = ref<number | null>(null);
function fit() {
  const w = host.value?.clientWidth ?? 800;
  const mm = doc.value ? pageDimensions(doc.value.tokens).width : 210;
  scale.value = Math.min(1, Math.max(0.3, (w - 48) / ((mm / 25.4) * 96)));
}
useResizeObserver(host, fit);
watch(doc, () => nextTick(fit));
function onPaginated(r: PaginateResult) {
  pages.value = r.pages.length;
  nearPictures.onPages(r);
}

const { busy, download } = useReportFiles(() => id.value);
function openPrint(n: number) {
  window.open(`/print/${id.value}?v=${n}`, "_blank");
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col lg:flex-row">
    <aside class="shrink-0 border-b border-line bg-bg [@media(max-height:500px)]:max-lg:max-h-24 [@media(max-height:500px)]:max-lg:overflow-y-auto lg:w-72 lg:border-b-0 lg:border-r">
      <div class="px-4 pb-2 pt-4">
        <h2 class="text-sm font-semibold text-ink">Delivered report</h2>
        <p class="mt-0.5 text-xs leading-relaxed text-muted [@media(max-height:500px)]:hidden">Each version as the testers delivered it. Findings for your systems are under Findings, with their deadlines.</p>
      </div>
      <ol v-if="versions.length" class="flex gap-1 overflow-x-auto px-2 pb-3 lg:flex-col lg:overflow-visible">
        <li v-for="(v, i) in versions" :key="v.number" class="shrink-0">
          <button
            type="button"
            class="flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left hover:bg-hover"
            :class="selected?.number === v.number && 'bg-active'"
            :aria-current="selected?.number === v.number ? 'true' : undefined"
            @click="pick(v.number)"
          >
            <Icon name="file-text" :size="16" class="mt-0.5 shrink-0 text-muted" />
            <span class="min-w-0">
              <span class="flex items-center gap-1.5 text-sm font-medium text-ink">
                Version {{ v.versionLabel || v.number }}
                <span v-if="i === 0" class="rounded bg-accent-soft px-1.5 text-2xs font-semibold leading-4 text-accent">Latest</span>
              </span>
              <span class="block text-xs text-muted">{{ formatDate(v.createdAt, { day: "numeric", month: "short", year: "numeric" }) }}<template v-if="v.author"> · {{ v.author }}</template></span>
              <span v-if="v.note" class="mt-1 line-clamp-2 block text-xs text-ink-2">{{ v.note }}</span>
            </span>
          </button>
        </li>
      </ol>
      <PdfPassword v-if="versions.length && engagement.pdf.protected" :engagement-id="id" class="mx-4 mb-3" />
    </aside>

    <section ref="host" class="sk-preview sk-scroll relative min-h-0 min-w-0 flex-1 overflow-y-auto">
      <EmptyState
        v-if="!versions.length"
        icon="file-clock"
        title="Not delivered yet"
        description="The report appears here once the testers deliver it. Findings for your systems are released to you at the same time."
      />
      <template v-else-if="selected">
        <div class="sticky top-0 z-10 flex min-h-11 [@media(max-height:500px)]:static flex-wrap items-center gap-x-2 gap-y-1 max-lg:py-2 border-b border-line bg-[color-mix(in_oklab,var(--sk-bg)_92%,transparent)] px-4 text-sm backdrop-blur">
          <span class="font-medium text-ink">Version {{ selected.versionLabel || selected.number }}</span>
          <span class="text-xs text-muted">{{ formatDate(selected.createdAt, { day: "numeric", month: "long", year: "numeric" }) }}<template v-if="pages"> · {{ plural(pages, "page") }}</template></span>
          <div class="ml-auto flex items-center gap-1.5 max-lg:w-full max-lg:justify-end">
            <Button size="sm" variant="ghost" icon="printer" @click="openPrint(selected.number)">Print view</Button>
            <ReportDownload variant="primary" :busy="!!busy" :password="engagement.pdf.protected" @download="(f) => download(f, { version: selected!.number })" />
          </div>
        </div>
        <div v-if="loading" class="grid place-items-center py-24"><Spinner :size="18" /></div>
        <p v-else-if="failed" class="px-6 py-16 text-center text-sm text-danger">{{ failed }}</p>
        <div v-else-if="doc && ctx" class="sk-preview-pages pt-6" :style="{ '--sk-preview-scale': scale }">
          <ClientOnly>
            <PagedDocument :doc="doc.content" :ctx="ctx" :debounce="0" @paginated="onPaginated" />
          </ClientOnly>
        </div>
      </template>
    </section>
  </div>
</template>
