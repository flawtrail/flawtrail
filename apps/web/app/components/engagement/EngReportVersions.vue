<script setup lang="ts">
// Delivered report versions, to download as PDF or Word. A version's PDF is
// made once by the worker and kept; a Word file may take a few seconds.
const props = defineProps<{
  engagementId: string;
  /** Their PDFs have a password. */
  password: boolean;
  reports: { id: string; number: number; kind: string; versionLabel: string; note: string; createdAt: string; hasPdf: boolean; author: string }[];
}>();

const { busy, download } = useReportFiles(() => props.engagementId);
</script>

<template>
  <PdfPassword v-if="reports.length && password" :engagement-id="engagementId" class="mt-2" />
  <ul v-if="reports.length" class="flex flex-col divide-y divide-line">
    <li v-for="r in reports" :key="r.id" class="flex items-center gap-3 py-2.5">
      <div class="min-w-0 flex-1">
        <p class="text-sm text-ink">
          Version {{ r.versionLabel || r.number }}
          <span v-if="r.kind !== 'delivery'" class="ml-1 text-xs text-muted">{{ r.kind }}</span>
        </p>
        <p class="truncate text-xs text-muted" :title="fullDate(r.createdAt)">{{ formatDate(r.createdAt, { day: "numeric", month: "short", year: "numeric" }) }}{{ r.author ? `, by ${r.author}` : "" }}</p>
        <p v-if="r.note" class="mt-0.5 line-clamp-2 text-xs text-muted">{{ r.note }}</p>
      </div>
      <ReportDownload size="xs" :label="`Download version ${r.versionLabel || r.number}`" :busy="busy === `v${r.number}`" :disabled="!!busy" :password="password" @download="(f) => download(f, { version: r.number })" />
    </li>
  </ul>
  <p v-else class="text-sm text-faint">No report delivered yet.</p>
</template>
