<script setup lang="ts">
import { composeLetter, letterTotals, pageDimensions, type LetterChoices, type LetterSource, type ThemeTokens } from "@flawtrail/core";
import { BUILTIN_COMPONENTS, PagedDocument, createRenderContext } from "@flawtrail/renderer";
import { buildComponentRegistry } from "@flawtrail/renderer/custom";
import { Button, Dialog, Spinner, Switch, TextArea, TextField } from "@flawtrail/ui";
import { useResizeObserver } from "@vueuse/core";

// The letter that goes with a delivered report, which the customer can show to
// others: the few choices there are, and the pages as they will be. The browser
// puts the preview together as the worker does the file.
const props = defineProps<{ engagementId: string; busy: boolean; /** The PDF gets the one of the engagement. */ password: boolean }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ download: [format: ReportFormat, choices: LetterChoices] }>();
const { can } = useMe();

const letter = shallowRef<{ source: LetterSource; tokens: ThemeTokens } | null>(null);
const choices = reactive<LetterChoices>({ to: "", counts: true, note: "" });
const failed = ref("");
watch(open, async (o) => {
  if (!o) return;
  failed.value = "";
  try {
    const r = await $fetch<{ source: LetterSource; choices: LetterChoices; tokens: ThemeTokens }>(`/api/engagements/${props.engagementId}/letter`);
    // What somebody typed is still there after closing it by accident.
    if (!letter.value) Object.assign(choices, r.choices);
    letter.value = r;
  } catch (e) {
    failed.value = errorMessage(e, "The letter couldn't be opened.");
  }
});

const made = computed(() => letter.value && composeLetter(letter.value.source, choices));
const ctx = computed(
  () =>
    made.value &&
    createRenderContext({
      tokens: letter.value!.tokens,
      meta: made.value.meta,
      components: buildComponentRegistry(BUILTIN_COMPONENTS, []),
      assetUrl: (id) => `/api/assets/${encodeURIComponent(id)}`,
      mode: "preview",
    }),
);
const unfixed = computed(() => {
  const t = letter.value && letterTotals(letter.value.source.counts);
  return t ? t.found - t.fixed : 0;
});

const host = useTemplateRef<HTMLElement>("host");
const width = ref(0);
useResizeObserver(host, (e) => (width.value = e[0]?.contentRect.width ?? 0));
const scale = computed(() => (letter.value ? Math.min(1, Math.max(0.2, width.value / ((pageDimensions(letter.value.tokens).width / 25.4) * 96))) : 1));
</script>

<template>
  <Dialog v-model:open="open" title="Customer letter" description="For the customer to show to others who ask for a pentest. It says what was tested and how it stands today, and nothing about any finding." size="2xl" body-class="px-5 pb-5">
    <p v-if="failed" class="py-10 text-center text-sm text-danger" role="alert">{{ failed }}</p>
    <div v-else class="grid gap-5 md:grid-cols-[19rem_minmax(0,1fr)]">
      <form id="customer-letter" class="flex flex-col gap-4" @submit.prevent="emit('download', 'pdf', { ...choices })">
        <TextField v-model="choices.to" label="Addressed to" :placeholder="letter?.source.customer ?? ''" :help="letter?.source.customer ? 'Empty uses the name of the customer.' : 'Leave it empty for a letter to anyone.'" />
        <div>
          <Switch v-model="choices.counts" label="Say how many findings there are" />
          <p v-if="unfixed && choices.counts" class="mt-1.5 text-xs text-muted">{{ plural(unfixed, "finding") }} {{ unfixed === 1 ? "is" : "are" }} still open, and the letter says so.</p>
        </div>
        <TextArea v-model="choices.note" label="Something to add (optional)" :rows="4" placeholder="For example what the test was limited to. An empty line starts a new paragraph." />
        <PdfPassword v-if="password" :engagement-id="engagementId" />
      </form>
      <!-- A picture of the pages: what is in them stands beside it or comes from the engagement. -->
      <div class="sk-preview sk-scroll h-[min(62dvh,46rem)] overflow-y-auto rounded-md border border-line p-3 max-md:h-[70dvh]">
        <div ref="host" class="sk-preview-pages" :style="{ '--sk-preview-scale': scale }" role="img" aria-label="Preview of the letter">
          <div v-if="!ctx || !width" class="grid place-items-center py-24"><Spinner :size="18" /></div>
          <div v-else inert>
            <PagedDocument :doc="made!.content" :ctx="ctx" :debounce="250" />
          </div>
        </div>
      </div>
    </div>
    <template v-if="!failed" #footer>
      <Button variant="ghost" class="max-sm:hidden" @click="open = false">Close</Button>
      <Button v-if="can('reports.word')" variant="secondary" icon="pencil-line" :disabled="!letter || busy" @click="emit('download', 'docx', { ...choices })">Download as Word</Button>
      <Button type="submit" form="customer-letter" variant="primary" icon="file-down" :loading="busy" :disabled="!letter">Download PDF</Button>
    </template>
  </Dialog>
</template>
