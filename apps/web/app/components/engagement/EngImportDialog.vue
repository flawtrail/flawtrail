<script setup lang="ts">
import { fileSize } from "@flawtrail/core";
import type { ImportProblem, ScanAssets } from "~/composables/useInventoryImport";
import { Button, Checkbox, Dialog, ErrorText, Icon, Select, SuggestField, Switch } from "@flawtrail/ui";

// Upload a scanner export. Every issue becomes a triage item; issues seen
// before (same fingerprint) update the existing item instead of repeating it.
const props = defineProps<{ engagementId: string; plugins?: boolean }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ imported: [] }>();

/** `batchId` is null when nothing in the file was new: then the journal has no record of it. */
interface ImportResult { batchId: string | null; tool: string; toolLabel: string; created: number; updated: number; unchanged: number; skipped: number; attackPaths?: number; warnings: string[]; problem?: ImportProblem; inventory?: ScanAssets | { problem: ImportProblem } }

// The hosts in it can go to the asset inventory of the engagement's customer as well, where its rules offer that.
const { data: offer, execute: ask } = useFetch(() => `/api/engagements/${props.engagementId}/imports`, { immediate: false, watch: false });
const beside = computed(() => offer.value?.inventory ?? null);
const withAssets = ref(false);
const network = ref("");
const assets = computed(() => (result.value?.inventory && !("problem" in result.value.inventory) ? result.value.inventory : null));
const noAssets = computed(() => (result.value?.inventory && "problem" in result.value.inventory ? errorMessage({ data: result.value.inventory.problem }) : ""));

const { plugins } = usePlugins();
const importers = computed(() => (props.plugins ? plugins.value.flatMap((p) => p.importers) : []));
const BUILT_IN = [
  { value: "auto", label: "Detect from the file" },
  { value: "burp", label: "Burp Suite", description: "Issues exported as XML" },
  { value: "nessus", label: "Nessus", description: ".nessus (v2)" },
  { value: "nuclei", label: "Nuclei", description: "JSON Lines (-jsonl) or a JSON export" },
  { value: "zap", label: "OWASP ZAP", description: "Traditional report, JSON or XML" },
  { value: "sarif", label: "SARIF", description: "Code scanners: CodeQL, Semgrep and others" },
];
const tools = computed(() => [...BUILT_IN, ...importers.value.map((i) => ({ value: i.tool, label: i.label, description: i.accepts }))]);
const accept = computed(() => [...new Set([".xml", ".nessus", ".json", ".jsonl", ".sarif", ...importers.value.flatMap((i) => i.extensions)])].join(","));
/** Where whoever may do that describes files that nobody knows. */
const describe = computed(() => (props.plugins ? plugins.value : []).flatMap((p) => (p.addsFormats ? [{ name: p.name, to: `/settings/plugins/${p.id}/${p.addsFormats}` }] : [])));
const formats = computed(() => `Burp Suite XML, .nessus, Nuclei JSONL, ZAP JSON or XML, SARIF${importers.value.map((i) => `, ${i.label}`).join("")}. Up to 25 MB.`);

const ASSET_COUNTS = ["created", "enriched", "unchanged", "review", "rejected"] as const;
const file = ref<File | null>(null);
const tool = ref("auto");
const informational = ref(false);
const dragging = ref(false);
const busy = ref(false);
const error = ref<string | null>(null);
const result = ref<ImportResult | null>(null);

watch(open, async (v) => {
  if (!v) return;
  file.value = null;
  tool.value = "auto";
  informational.value = false;
  error.value = null;
  result.value = null;
  await ask();
  withAssets.value = !!beside.value?.ticked;
  network.value = beside.value?.networks[0] ?? "";
}, { immediate: true });

const MAX = 25 * 1024 * 1024;
function choose(f: File | null | undefined) {
  error.value = null;
  if (!f) return;
  if (/\.(?:md|markdown)$/i.test(f.name) && !accept.value.includes(".md")) {
    error.value = "That is a Markdown file, not a scan. To import findings you wrote, use New finding, Import from files on the Findings page.";
    return;
  }
  if (f.size > MAX) {
    error.value = "The file is larger than 25 MB. Split the scan or export fewer issues.";
    return;
  }
  file.value = f;
}
function onDrop(e: DragEvent) {
  dragging.value = false;
  choose(e.dataTransfer?.files?.[0]);
}

async function upload() {
  if (!file.value || busy.value) return;
  busy.value = true;
  error.value = null;
  const form = new FormData();
  form.append("file", file.value);
  if (tool.value !== "auto") form.append("tool", tool.value);
  form.append("includeInformational", String(informational.value));
  if (beside.value && withAssets.value) {
    form.append("inventory", "true");
    form.append("network", network.value);
  }
  try {
    const answer = await api<ImportResult>(`/api/engagements/${props.engagementId}/imports`, { method: "POST", body: form, quiet: true });
    // Nothing came of it: they can choose something else and try again.
    if (answer.problem && answer.inventory && "problem" in answer.inventory) {
      error.value = [...new Set([errorMessage({ data: answer.problem }), errorMessage({ data: answer.inventory.problem })])].join(" ");
      return;
    }
    result.value = answer;
    emit("imported");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" title="Import scan results" description="Each issue goes to triage, where the team accepts, merges or dismisses it. Issues you have imported before are updated, not duplicated." size="md">
    <div v-if="!result" class="flex flex-col gap-4">
      <label
        class="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-7 text-center transition-colors focus-within:outline-2 focus-within:outline-accent"
        :class="dragging ? 'border-accent bg-accent-soft' : 'border-line-strong hover:bg-hover'"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <Icon :name="file ? 'file-check-2' : 'file-up'" :size="22" :class="file ? 'text-success' : 'text-faint'" />
        <template v-if="file">
          <span class="max-w-full truncate text-sm font-medium text-ink">{{ file.name }}</span>
          <span class="text-xs text-muted">{{ fileSize(file.size) }}. Drop another file to replace it.</span>
        </template>
        <template v-else>
          <span class="text-sm font-medium text-ink">Drop a scan export here, or choose a file</span>
          <span class="text-xs text-muted">{{ formats }}</span>
        </template>
        <input type="file" class="sr-only" :accept="accept" @change="choose(($event.target as HTMLInputElement).files?.[0])" />
      </label>
      <div>
        <Select v-model="tool" label="Scanner" :options="tools" />
        <p v-for="d in describe" :key="d.to" class="mt-1.5 text-xs text-muted">Importing a CSV file from another tool? <NuxtLink :to="d.to" class="font-medium sk-link">Describe it once in {{ d.name }}</NuxtLink>.</p>
      </div>
      <Switch v-model="informational" label="Include informational issues" help="Mostly noise, such as missing headers, banners and version strings." />
      <div v-if="beside" class="flex flex-col gap-3">
        <Checkbox v-model="withAssets" :disabled="busy" :label="$t('inventory.import.scan.add')" :help="beside.customer ? $t('inventory.import.scan.addHelp', { customer: beside.customer }) : $t('inventory.import.scan.addHelpOwn')" />
        <SuggestField v-if="withAssets" v-model="network" class="pl-6.5" :label="$t('inventory.import.network')" :suggestions="beside.networks" :disabled="busy" :maxlength="120" :placeholder="$t('inventory.import.networkUsual')" :help="$t('inventory.import.networkHelp')" />
      </div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </div>
    <div v-else class="flex flex-col gap-4">
      <p v-if="result.problem" class="flex items-start gap-1.5 text-sm text-ink">
        <Icon name="info" :size="15" class="mt-0.5 shrink-0 text-muted" />
        <span class="min-w-0 [overflow-wrap:anywhere]">{{ $t("inventory.import.scan.noFindings", { reason: errorMessage({ data: result.problem }) }) }}</span>
      </p>
      <p v-else class="flex items-start gap-1.5 text-sm text-ink">
        <Icon :name="result.batchId ? 'circle-check' : 'info'" :size="15" :class="['mt-0.5 shrink-0', result.batchId ? 'text-success' : 'text-muted']" />
        <span v-if="result.batchId" class="min-w-0 [overflow-wrap:anywhere]">Imported {{ file?.name }} as {{ result.toolLabel }} results.</span>
        <span v-else class="min-w-0 [overflow-wrap:anywhere]">Nothing in {{ file?.name }} is new, so nothing was imported and the journal has no record of it.</span>
      </p>
      <dl v-if="!result.problem" class="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
        <div><dt class="text-xs text-muted">New in triage</dt><dd class="text-lg font-semibold tabular-nums text-ink">{{ result.created }}</dd></div>
        <div><dt class="text-xs text-muted">Updated</dt><dd class="text-lg font-semibold tabular-nums text-ink">{{ result.updated }}</dd></div>
        <div><dt class="text-xs text-muted">Already known</dt><dd class="text-lg font-semibold tabular-nums text-ink">{{ result.unchanged }}</dd></div>
        <div><dt class="text-xs text-muted">Skipped</dt><dd class="text-lg font-semibold tabular-nums text-ink">{{ result.skipped }}</dd></div>
      </dl>
      <p v-if="result.attackPaths" class="flex items-start gap-2 text-sm text-ink-2">
        <Icon name="route" :size="15" class="mt-0.5 shrink-0 text-muted" />
        <span>{{ plural(result.attackPaths, "attack path") }} proposed. <NuxtLink :to="`/engagements/${engagementId}/paths`" class="font-medium sk-link" @click="open = false">Review {{ result.attackPaths === 1 ? "it" : "them" }}</NuxtLink> before you include {{ result.attackPaths === 1 ? "it" : "them" }} in the report.</span>
      </p>
      <div v-if="result.warnings.length" class="rounded-md bg-warning-soft px-3 py-2 text-sm text-ink-2">
        <p class="font-medium text-warning">{{ plural(result.warnings.length, "warning") }}</p>
        <ul class="mt-1 list-disc space-y-0.5 pl-5 text-xs">
          <li v-for="(w, i) in result.warnings.slice(0, 8)" :key="i">{{ w }}</li>
        </ul>
        <p v-if="result.warnings.length > 8" class="mt-1 text-xs text-muted">And {{ result.warnings.length - 8 }} more.</p>
      </div>
      <section v-if="result.inventory" :aria-label="$t('inventory.title')" class="flex flex-col gap-3 border-t border-line pt-4 text-sm">
        <h3 class="font-medium text-ink">{{ $t("inventory.title") }}</h3>
        <ErrorText v-if="!assets">{{ $t("inventory.import.scan.failed", { reason: noAssets }) }}</ErrorText>
        <template v-else>
          <p v-if="assets.state === 'working'" class="text-ink-2">{{ $t("inventory.import.scan.later") }}</p>
          <p v-else-if="assets.again" class="text-ink-2">{{ $t("inventory.import.again", { when: fullDate(assets.again.at) }) }}</p>
          <dl v-else-if="assets.counts" class="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-5">
            <div v-for="c in ASSET_COUNTS" :key="c"><dt class="text-xs text-muted">{{ $t(`inventory.import.counts.${c}`) }}</dt><dd class="text-lg font-semibold tabular-nums text-ink">{{ formatNumber(assets.counts[c]) }}</dd></div>
          </dl>
          <p v-else class="text-ink-2">{{ $t("inventory.import.hidden", { count: assets.total }) }}</p>
          <p v-if="assets.why" class="text-ink-2 [overflow-wrap:anywhere]">{{ assets.why }}</p>
          <p v-if="assets.runId"><NuxtLink :to="`/inventory/sources?run=${assets.runId}`" class="font-medium sk-link" @click="open = false">{{ $t("inventory.import.openRun") }}</NuxtLink></p>
        </template>
      </section>
    </div>
    <template #footer>
      <template v-if="!result">
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button variant="primary" icon="file-input" :loading="busy" :disabled="!file" @click="upload">Import</Button>
      </template>
      <template v-else>
        <Button variant="ghost" @click="result = null; file = null">Import another</Button>
        <Button variant="primary" @click="open = false">{{ result.batchId ? "Review in triage" : "Close" }}</Button>
      </template>
    </template>
  </Dialog>
</template>
