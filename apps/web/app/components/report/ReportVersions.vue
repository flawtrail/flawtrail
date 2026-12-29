<script setup lang="ts">
import { Button, EmptyState, Icon, Spinner } from "@flawtrail/ui";

// Delivered versions of the report. Each is frozen with the data and the
// theme version it was delivered with; its PDF is made once and kept.

export interface ReportVersionRow {
  number: number;
  kind: string;
  versionLabel: string;
  note: string;
  date: string;
  pdfAssetId: string | null;
  author: string;
}

const props = defineProps<{
  engagementId: string;
  /** What is being made into a file (v<n> or live). */
  busy: string | null;
  /** Bump to reload (after a delivery). */
  reloadKey: number;
  canDeliver: boolean;
  /** Its PDFs have a password. */
  password: boolean;
  canShare: boolean;
  /** Released findings without a system. */
  unseen: number;
}>();
const emit = defineEmits<{ download: [format: ReportFormat, version: number]; view: [version: number]; deliver: []; share: [version: ReportVersionRow] }>();

const items = ref<ReportVersionRow[] | null>(null);
/** A version just delivered has no PDF for a moment. */
const rendering = (v: ReportVersionRow) => !v.pdfAssetId && Date.now() - new Date(v.date).getTime() < 5 * 60_000;
const failed = ref(false);
async function load() {
  failed.value = false;
  try {
    items.value = (await $fetch<{ items: ReportVersionRow[] }>(`/api/engagements/${props.engagementId}/versions`)).items;
  } catch {
    failed.value = true;
  }
}
onMounted(load);
watch(() => props.reloadKey, load);
// A freshly delivered version's PDF is rendered in the background; look again until it's there.
let timer: ReturnType<typeof setTimeout> | null = null;
watch(
  items,
  (rows) => {
    if (timer) clearTimeout(timer);
    if (rows?.some(rendering)) timer = setTimeout(load, 4000);
  },
);
onBeforeUnmount(() => timer && clearTimeout(timer));
</script>

<template>
  <div class="flex flex-col px-3 py-3">
    <div v-if="items === null && !failed" class="grid place-items-center py-10"><Spinner :size="16" /></div>
    <p v-else-if="failed" class="px-1 py-6 text-sm text-danger" role="alert">The versions couldn't be loaded. <button type="button" class="underline" @click="load">Try again</button></p>
    <template v-else-if="items && !items.length">
      <EmptyState compact icon="history" title="Not delivered yet" description="Delivering saves the report as version 1 with a PDF, and releases the findings that passed QA to the system owners." />
      <Button v-if="canDeliver" size="sm" variant="secondary" icon="send" class="mx-auto" @click="emit('deliver')">Deliver report…</Button>
    </template>
    <p v-if="unseen && items?.length" class="mb-2 flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-sm text-warning">
      <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
      <span>
        {{ plural(unseen, "finding") }} {{ unseen === 1 ? "has" : "have" }} no system, so no system owner sees {{ unseen === 1 ? "it" : "them" }}.
        <NuxtLink :to="`/engagements/${engagementId}/findings?system=none`" class="font-medium underline underline-offset-2">Show {{ unseen === 1 ? "it" : "them" }}</NuxtLink>
      </span>
    </p>
    <PdfPassword v-if="password && items?.length" :engagement-id="engagementId" class="mb-2" />
    <ol v-if="items?.length" class="flex flex-col gap-2">
      <li v-for="(v, i) in items" :key="v.number" class="rounded-lg border border-line bg-panel p-3">
        <div class="flex items-center gap-2">
          <span class="grid size-6 shrink-0 place-items-center rounded-md bg-sunken font-mono text-xs font-semibold text-ink-2">{{ v.number }}</span>
          <span class="text-sm font-medium text-ink">Version {{ v.versionLabel || v.number }}</span>
          <span v-if="i === 0" class="rounded bg-accent-soft px-1.5 text-2xs font-semibold leading-4 text-accent">Latest</span>
          <span class="ml-auto text-xs text-faint" :title="fullDate(v.date)">{{ formatDate(v.date, { day: "numeric", month: "short", year: "numeric" }) }}</span>
        </div>
        <p class="mt-1 pl-8 text-xs text-muted">{{ v.kind === "delivery" ? "Delivered" : "Saved" }}<template v-if="v.author"> by {{ v.author }}</template></p>
        <p v-if="v.note" class="mt-2 whitespace-pre-wrap pl-8 text-sm leading-relaxed text-ink-2">{{ v.note }}</p>
        <div class="mt-2.5 flex flex-wrap items-center gap-1.5 pl-8">
          <Button size="xs" variant="secondary" icon="eye" @click="emit('view', v.number)">View</Button>
          <ReportDownload size="xs" :what="`version ${v.versionLabel || v.number}`" :busy="busy === `v${v.number}`" :disabled="!!busy" :pdf-pending="rendering(v)" :password="password" @download="(f) => emit('download', f, v.number)" />
          <Button v-if="canShare && v.kind === 'delivery'" size="xs" variant="ghost" icon="link" :aria-label="`Share by link: version ${v.versionLabel || v.number}`" @click="emit('share', v)">Share by link</Button>
        </div>
      </li>
    </ol>
    <p class="mt-4 flex gap-2 px-1 text-xs leading-relaxed text-faint">
      <Icon name="info" :size="13" class="mt-0.5 shrink-0" />
      System owners can see these versions, but not the draft.
    </p>
  </div>
</template>
