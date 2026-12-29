<script setup lang="ts">
import { SAMPLE_SIZES } from "@flawtrail/core";
import { Button, Notice, ProductMark, Segmented, Select, Spinner, Tabs, Tooltip } from "@flawtrail/ui";
import { computed, ref, watch, watchEffect } from "vue";
import ComponentsView from "./ComponentsView.vue";
import { queryOf, startAsked, useKit, useReport } from "./kit";
import ProblemList from "./ProblemList.vue";
import ReportView from "./ReportView.vue";
import { canChoose, dark, toggleScheme } from "./scheme";

const { state, lost } = useKit();
const asked = startAsked();
const { answer, failed } = useReport(asked, state);

const view = ref("report");
const sizes = computed(() => [
  ...SAMPLE_SIZES.map((n) => ({ label: n ? `${n} findings` : "No findings", value: String(n) })),
  ...(state.value?.own ? [{ label: state.value.own, value: "own" }] : []),
]);
// Somebody who gave a report wants to see that one.
watch(() => state.value?.own, (own) => own && (asked.sample = "own"), { once: true });
watchEffect(() => (document.title = state.value ? `${state.value.name} – theme kit` : "Theme kit"));

const making = ref<"pdf" | "docx" | null>(null);
const notMade = ref("");
async function make(format: "pdf" | "docx") {
  if (making.value) return;
  making.value = format;
  notMade.value = "";
  try {
    const res = await fetch(`/api/${format}?${queryOf(asked)}`);
    if (!res.ok) throw new Error(((await res.json()) as { message: string }).message);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await res.blob());
    a.download = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `report.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  } catch (e) {
    notMade.value = (e as Error).message;
  } finally {
    making.value = null;
  }
}
const problem = computed(() => lost.value || state.value?.error || notMade.value || (state.value?.problems.length ? "" : failed.value));
</script>

<template>
  <div class="flex h-full flex-col bg-bg text-ink">
    <header class="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-panel px-4 pt-2 sm:pt-0">
      <div class="flex min-w-0 items-center gap-2.5 sm:py-2.5">
        <ProductMark :size="22" />
        <h1 class="truncate font-semibold" :title="state?.path">{{ state?.name ?? "Theme kit" }}</h1>
      </div>
      <Tabs v-model="view" :tabs="[{ label: 'Report', value: 'report' }, { label: 'Components', value: 'components' }]" class="order-last w-full sm:order-none sm:w-auto sm:self-end" aria-label="What to look at" />
      <div class="ml-auto flex items-center gap-1.5">
        <Button variant="ghost" icon="download" :loading="making === 'pdf'" :disabled="!answer" @click="make('pdf')">PDF</Button>
        <Button variant="ghost" icon="download" :loading="making === 'docx'" :disabled="!answer" @click="make('docx')">Word</Button>
        <Tooltip v-if="canChoose" :content="dark ? 'Light' : 'Dark'">
          <Button variant="ghost" square :icon="dark ? 'sun' : 'moon'" :aria-label="dark ? 'Use light colours' : 'Use dark colours'" @click="toggleScheme" />
        </Tooltip>
      </div>
    </header>

    <div class="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-4 py-2" role="group" aria-label="The report it is shown with">
      <Select v-model="asked.sample" size="xs" class="w-40" :options="sizes" aria-label="Report" />
      <template v-if="asked.sample !== 'own'">
        <Segmented v-model="asked.lang" size="xs" aria-label="Language" :options="[{ label: 'English', value: 'en' }, { label: 'Norwegian', value: 'nb' }]" />
      </template>
      <Segmented v-model="asked.stage" size="xs" aria-label="Kind of report" :options="[{ label: 'Draft', value: 'draft' }, { label: 'Final', value: 'final' }, { label: 'Retest', value: 'retest' }]" />
      <!-- What goes with the view: page and zoom, or nothing. -->
      <div id="kit-tools" class="contents" />
    </div>

    <Notice v-if="problem" tone="danger" class="m-3" role="alert"><p>{{ problem }}</p></Notice>
    <ProblemList v-if="state" :problems="state.problems" :notes="state.notes" :behind="state.behind" />

    <main class="min-h-0 flex-1">
      <template v-if="answer">
        <ReportView v-if="view === 'report'" :answer="answer" />
        <ComponentsView v-else :answer="answer" />
      </template>
      <div v-else-if="!problem && !state?.problems.length" class="grid h-full place-items-center text-muted"><Spinner /></div>
    </main>
  </div>
</template>
