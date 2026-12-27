<script setup lang="ts">
import { EVIDENCE_META, FINDING_FILES_MAX, NARRATIVE_FIELDS, TEMPLATE_FILES_MAX, cweLabel, pictureFiles } from "@flawtrail/core";
import { languageName } from "@flawtrail/i18n";
import { Button, Checkbox, Dialog, Icon, Select, Spinner } from "@flawtrail/ui";
import type { FoundFile } from "~/utils/archives";
import type { Found, FoundFinding } from "~/utils/finding-files";

// Findings or templates people have elsewhere: Markdown files, or an export
// from SysReptor or Ghostwriter. The files are read here; the person sees what
// is in them and picks what to bring in. Pictures and evidence are uploaded
// first, then `save` sends everything at once. After an error everything stays
// as it was, uploads too.

const props = defineProps<{
  into: "engagement" | "library";
  /** Whose the pictures are. Those of the library are nobody's. */
  engagementId?: string;
  /** Gets what `known` needs. */
  ready?: () => Promise<void>;
  /** Says that something with this title is there already, or "". */
  known: (f: FoundFinding) => string;
  about?: (f: FoundFinding) => string[];
  warn?: (f: FoundFinding) => string[];
  /** Sends them. Gives what to do next, unless the window was closed in the meantime. */
  save: (list: FoundFinding[], uploaded: (f: FoundFinding, path: string, kind: "evidence" | "image") => string | null) => Promise<(() => unknown) | void>;
}>();
const open = defineModel<boolean>("open", { default: false });

const { me } = useMe();
const library = computed(() => props.into === "library");
const noun = computed(() => (library.value ? "template" : "finding"));
const max = computed(() => (library.value ? TEMPLATE_FILES_MAX : FINDING_FILES_MAX));

const step = ref<"choose" | "reading" | "review" | "saving">("choose");
const found = shallowRef<Found>({ findings: [], projects: [], notes: [], hint: "" });
/** What was chosen, for reading it again with the pictures that were missing. */
let sources: FoundFile[] = [];
const project = ref<string | null>(null);
const chosen = ref(new Set<number>());
const opened = ref(new Set<number>());
const error = ref("");
const dragging = ref(false);
const done = ref(0);
const total = ref(0);
/** Files that are already in Flawtrail, so trying again doesn't send them twice. */
const uploads = { evidence: new Map<File, string>(), image: new Map<File, string>() };
let run = 0;

function reset() {
  run++;
  step.value = "choose";
  found.value = { findings: [], projects: [], notes: [], hint: "" };
  sources = [];
  project.value = null;
  chosen.value = new Set();
  opened.value = new Set();
  uploads.evidence.clear();
  uploads.image.clear();
  error.value = "";
}
// Closing it while files are on their way stops them.
watch(open, (o) => (o ? reset() : void run++), { immediate: true });
onBeforeUnmount(() => run++);

// ── Read ──
async function read(files: Promise<FoundFile[]> | FoundFile[]) {
  const mine = ++run;
  error.value = "";
  step.value = "reading";
  try {
    const list = await files;
    if (mine !== run) return;
    if (!list.length) return void (step.value = "choose");
    const [r] = await Promise.all([findFindings(list, props.into, me.value?.reportLanguages ?? []), props.ready?.()]);
    if (mine !== run) return;
    sources = list;
    found.value = r;
    // Which of several projects is meant, only the person knows.
    choose(r.projects.length === 1 ? "0" : null);
    step.value = "review";
  } catch (e) {
    if (mine !== run) return;
    error.value = errorMessage(e, (e as Error).message || "The files couldn't be read.");
    step.value = "choose";
  }
}
function drop(e: DragEvent) {
  dragging.value = false;
  if (e.dataTransfer) void read(droppedFiles(e.dataTransfer));
}
function filesOf(e: Event): FoundFile[] {
  const input = e.target as HTMLInputElement;
  const files = chosenFiles(input.files);
  // So that choosing the same file again is a change too.
  input.value = "";
  return files;
}
function pick(e: Event) {
  const files = filesOf(e);
  if (files.length) void read(files);
}
const folderInput = ref<HTMLInputElement | null>(null);
const example = () => saveFile(new Blob([EXAMPLE_FINDING], { type: "text/markdown" }), "example-finding.md");

// ── Review ──
const PAGE = 100;
const shown = ref(PAGE);
const listed = computed(() => found.value.findings.filter((f) => String(f.project) === project.value));
/** Templates in the file that have the title of one before them. */
const repeated = computed(() => {
  const seen = new Set<string>();
  const again = new Set<number>();
  for (const f of library.value ? listed.value : []) {
    const key = `${f.language} ${f.title.trim().toLowerCase()}`;
    if (seen.has(key)) again.add(f.id);
    seen.add(key);
  }
  return again;
});
const here = (f: FoundFinding) => props.known(f) || (repeated.value.has(f.id) ? "There is another one with this title above." : "");
function choose(which: string | null | undefined) {
  project.value = which ?? null;
  chosen.value = new Set(listed.value.filter((f) => !here(f)).slice(0, max.value).map((f) => f.id));
  opened.value = new Set(listed.value.length === 1 ? [listed.value[0]!.id] : []);
  shown.value = PAGE;
}
const projectOptions = computed(() => found.value.projects.map((p, i) => ({ value: String(i), label: p.name || p.label, description: `${p.name ? `${p.label}, ` : ""}${plural(p.count, noun.value)}` })));
const current = computed(() => found.value.projects[Number(project.value ?? -1)]);
const notes = computed(() => [...found.value.notes, ...(current.value?.notes ?? [])]);
const rows = computed(() =>
  listed.value.slice(0, shown.value).map((f) => {
    const pictures = new Set(pictureFiles(f).filter((p) => f.files.has(p))).size;
    const markdown = current.value?.label === "Markdown";
    return {
      f,
      here: here(f),
      about: [markdown && f.from, ...(props.about?.(f) ?? []), f.cwe && `CWE-${f.cwe}`, pictures && plural(pictures, "picture"), f.evidence.length && plural(f.evidence.length, "piece of evidence", "pieces of evidence")].filter(Boolean).join(", "),
      warnings: [...f.warnings, ...(props.warn?.(f) ?? [])],
    };
  }),
);
const allChosen = computed({ get: () => chosen.value.size === listed.value.length, set: (v) => (chosen.value = new Set(v ? listed.value.map((f) => f.id) : [])) });
function toggled(set: Set<number>, id: number) {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

// ── Pictures that didn't come along ──
const missing = computed(() => [...new Set(listed.value.flatMap((f) => f.missing))]);
const missingInput = ref<HTMLInputElement | null>(null);
const adding = ref(false);
async function addMissing(e: Event) {
  const more = filesOf(e);
  if (!more.length) return;
  const mine = ++run;
  error.value = "";
  adding.value = true;
  try {
    // A second one with a name takes the place of the first.
    const names = new Set(more.map((f) => f.path.toLowerCase()));
    const list = [...sources.filter((f) => !names.has(f.path.toLowerCase())), ...more];
    const r = await findFindings(list, props.into, me.value?.reportLanguages ?? []);
    if (mine !== run) return;
    const used = new Set(r.findings.flatMap((f) => [...f.files.values()]));
    const before = missing.value.length;
    sources = list;
    found.value = r;
    const unused = more.filter((f) => !used.has(f.file));
    if (unused.length && missing.value.length === before) error.value = `They are found by their names, and none is called ${unused[0]!.path}.`;
  } catch (e) {
    if (mine === run) error.value = (e as Error).message;
  } finally {
    adding.value = false;
  }
}

// ── Save ──
/** When uploads began, to stay below what the server takes in a minute. */
const started: number[] = [];
const PER_MINUTE = 240;
async function upload(file: File, kind: "evidence" | "image"): Promise<void> {
  if (uploads[kind].has(file)) return;
  const wait = started.length < PER_MINUTE ? 0 : started.at(-PER_MINUTE)! + 60_500 - Date.now();
  started.push(Date.now() + Math.max(0, wait));
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  const { id } = await (kind === "evidence" ? uploadEvidence(file) : uploadAsset(file, "image", props.engagementId)).catch((e) => {
    throw new Error(`${file.name}: ${(e as Error).message}`);
  });
  uploads[kind].set(file, id);
}

async function send() {
  if (step.value !== "review" || !chosen.value.size) return;
  const mine = ++run;
  const list = listed.value.filter((f) => chosen.value.has(f.id));
  error.value = "";
  step.value = "saving";
  try {
    const waiting = new Map<string, { file: File; kind: "evidence" | "image" }>();
    const ids = new Map<File, number>();
    const need = (file: File | undefined, kind: "evidence" | "image") => {
      if (!file) return;
      if (!ids.has(file)) ids.set(file, ids.size);
      waiting.set(`${kind}:${ids.get(file)}`, { file, kind });
    };
    for (const f of list) {
      for (const p of pictureFiles(f)) need(f.files.get(p), "image");
      for (const e of f.evidence) if (e.file) need(f.files.get(e.file), "evidence");
    }
    const queue = [...waiting.values()];
    total.value = queue.length;
    done.value = 0;
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let next = queue.shift(); next && mine === run; next = queue.shift()) {
          // One that fails stops the others.
          await upload(next.file, next.kind).catch((e) => {
            queue.length = 0;
            throw e;
          });
          done.value++;
        }
      }),
    );
    if (mine !== run) return;
    const next = await props.save(list, (f, path, kind) => uploads[kind].get(f.files.get(path)!) ?? null);
    if (mine !== run) return;
    open.value = false;
    await next?.();
  } catch (e) {
    if (mine !== run) return;
    error.value = errorMessage(e, (e as Error).message);
    step.value = "review";
  }
}
</script>

<template>
  <Dialog
    v-model:open="open"
    size="lg"
    :title="step === 'review' || step === 'saving' ? 'Choose what to import' : `Import ${noun}s from files`"
    :description="
      step === 'review' || step === 'saving'
        ? library
          ? 'Nothing is saved yet. Testers can use them as soon as they are imported.'
          : 'Nothing is saved yet. They become drafts of yours, with the next numbers.'
        : library
          ? 'For a library you have elsewhere.'
          : 'For findings you wrote outside Flawtrail, or in another Flawtrail.'
    "
  >
    <div v-if="step === 'choose'" class="flex flex-col gap-4">
      <label
        class="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center transition-colors focus-within:outline-2 focus-within:outline-accent"
        :class="dragging ? 'border-accent bg-accent-soft' : 'border-line-strong hover:bg-hover'"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="drop"
      >
        <Icon name="file-up" :size="22" class="text-faint" />
        <span class="text-sm font-medium text-ink"><span class="pointer-coarse:hidden">Drop files, a folder or an export here</span><span class="hidden pointer-coarse:inline">Choose files or an export</span></span>
        <span class="text-xs text-muted">Pictures that are with them come along.<span class="pointer-coarse:hidden"> Or click to choose files.</span></span>
        <input type="file" class="sr-only" multiple accept=".md,.markdown,.mdown,.zip,.tar,.gz,.tgz,.json,.csv,.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.log" @change="pick" />
      </label>
      <p v-if="error" class="text-sm text-danger [overflow-wrap:anywhere]" role="alert">{{ error }}</p>
      <div class="flex flex-wrap gap-2">
        <Button icon="folder-open" @click="folderInput?.click()">Choose a folder</Button>
        <Button variant="ghost" icon="download" @click="example">Download an example</Button>
        <input ref="folderInput" type="file" class="hidden" webkitdirectory multiple aria-hidden="true" tabindex="-1" @change="pick" />
      </div>
      <dl class="grid gap-x-4 text-xs leading-relaxed sm:grid-cols-[auto_1fr] sm:gap-y-1.5">
        <dt class="font-medium text-ink-2">Markdown</dt>
        <dd class="text-muted max-sm:mb-2">Files, a folder or a ZIP, in English or Norwegian. Flawtrail looks for headings such as Description, Impact and Recommendation, and for the severity, CVSS and CWE.</dd>
        <dt class="font-medium text-ink-2">SysReptor</dt>
        <dd class="text-muted max-sm:mb-2">{{ library ? "An export of finding templates (.tar.gz), with their translations." : "An export of a project, or of only its findings (.tar.gz)." }}</dd>
        <dt class="font-medium text-ink-2">Ghostwriter</dt>
        <dd class="text-muted">{{ library ? "The CSV export of the finding library." : "The archive of a report (ZIP), or its JSON without the evidence files." }}</dd>
      </dl>
    </div>

    <div v-else-if="step === 'reading'" class="flex min-h-48 flex-col items-center justify-center gap-3" role="status">
      <Spinner :size="20" />
      <p class="text-sm text-ink-2">Reading the files</p>
    </div>

    <fieldset v-else :disabled="step === 'saving'" class="flex min-w-0 flex-col gap-4">
      <Select v-if="found.projects.length > 1" :model-value="project" :label="library ? 'Export' : 'Project'" :placeholder="library ? 'Choose an export' : 'Choose a project'" :options="projectOptions" :disabled="step === 'saving'" help="There is more than one in there. They are imported one at a time." @update:model-value="choose" />
      <p v-else-if="current" class="flex items-start gap-2 text-sm text-ink-2">
        <Icon name="file-check-2" :size="15" class="mt-0.5 shrink-0 text-muted" />
        <span class="min-w-0 [overflow-wrap:anywhere]">Recognised as {{ current.label }}<template v-if="current.name">: <span class="font-medium text-ink">{{ current.name }}</span></template></span>
      </p>
      <ul v-if="notes.length" class="flex flex-col gap-1 rounded-md bg-sunken px-3 py-2 text-xs text-ink-2">
        <li v-for="n in notes" :key="n" class="[overflow-wrap:anywhere]">{{ n }}</li>
      </ul>
      <template v-if="current">
        <div v-if="missing.length" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-sunken px-3 py-2">
          <p class="min-w-0 flex-1 basis-64 text-xs text-ink-2 [overflow-wrap:anywhere]">
            <span class="font-medium text-ink">{{ missing.length === 1 ? "One file isn't" : `${missing.length} files aren't` }} in there:</span> {{ missing.slice(0, 6).join(", ") }}<template v-if="missing.length > 6"> and {{ missing.length - 6 }} more</template>. {{ found.hint }}
          </p>
          <Button size="xs" icon="image-plus" :loading="adding" :disabled="step === 'saving'" @click="missingInput?.click()">Add {{ missing.length === 1 ? "it" : "them" }}</Button>
          <input ref="missingInput" type="file" class="hidden" multiple accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.log" aria-hidden="true" tabindex="-1" data-missing @change="addMissing" />
        </div>
        <slot name="options" :disabled="step === 'saving'" :findings="listed" />
        <div class="min-w-0">
          <div v-if="listed.length > 1" class="flex items-center justify-between gap-3 pb-2 text-xs text-muted">
            <Checkbox v-model="allChosen" :label="`All ${listed.length}`" :disabled="step === 'saving'" />
            <span>{{ chosen.size }} chosen</span>
          </div>
          <ul class="divide-y divide-line rounded-md border border-line">
            <li v-for="{ f, here: there, about: facts, warnings } in rows" :key="f.id" class="px-3 py-2.5" :data-found="f.id">
              <div class="flex items-start gap-3">
                <Checkbox :model-value="chosen.has(f.id)" :label="f.title" :help="facts" :disabled="step === 'saving'" class="min-w-0 flex-1 [overflow-wrap:anywhere]" @update:model-value="chosen = toggled(chosen, f.id)" />
                <SeverityBadge :severity="f.severity" />
                <Button variant="ghost" size="xs" square :icon="opened.has(f.id) ? 'chevron-up' : 'chevron-down'" :aria-expanded="opened.has(f.id)" :aria-label="`What is in ${f.title}`" @click="opened = toggled(opened, f.id)" />
              </div>
              <p v-if="there" class="mt-1 pl-6.5 text-xs text-ink-2">{{ there }}</p>
              <ul v-if="warnings.length" class="mt-1 flex flex-col gap-0.5 pl-6.5 text-xs text-warning">
                <li v-for="w in warnings" :key="w" class="[overflow-wrap:anywhere]">{{ w }}</li>
              </ul>
              <div v-if="opened.has(f.id)" class="mt-3 flex flex-col gap-4 border-t border-line pt-3 sm:pl-6.5">
                <dl v-if="f.cvssVector || f.cwe || f.affected.length || f.tags.length || f.language" class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                  <template v-if="f.language"><dt class="text-muted">Language</dt><dd class="min-w-0 text-ink">{{ languageName(f.language) }}</dd></template>
                  <template v-if="f.cvssVector"><dt class="text-muted">CVSS</dt><dd class="min-w-0 font-mono text-ink [overflow-wrap:anywhere]">{{ f.cvssVector }}</dd></template>
                  <template v-if="f.cwe"><dt class="text-muted">Weakness</dt><dd class="min-w-0 text-ink">{{ cweLabel(f.cwe) }}</dd></template>
                  <template v-if="f.affected.length"><dt class="text-muted">Affected</dt><dd class="min-w-0"><span v-for="a in f.affected.slice(0, 5)" :key="a" class="block font-mono text-ink [overflow-wrap:anywhere]">{{ a }}</span><span v-if="f.affected.length > 5" class="text-muted">and {{ f.affected.length - 5 }} more</span></dd></template>
                  <template v-if="f.tags.length"><dt class="text-muted">Tags</dt><dd class="min-w-0 text-ink">{{ f.tags.join(", ") }}</dd></template>
                </dl>
                <section v-for="n in NARRATIVE_FIELDS" :key="n.key">
                  <h4 class="mb-1 text-xs font-semibold text-ink">{{ n.label }}</h4>
                  <EngDocText :doc="f[n.key]" empty="Not in the file." />
                </section>
                <section v-if="f.evidence.length">
                  <h4 class="mb-1 text-xs font-semibold text-ink">Evidence</h4>
                  <ul class="flex flex-col gap-1 text-sm text-ink-2">
                    <li v-for="(e, i) in f.evidence" :key="i" class="flex items-start gap-2 [overflow-wrap:anywhere]">
                      <Icon :name="EVIDENCE_META[e.kind].icon" :size="14" class="mt-0.5 shrink-0 text-muted" />
                      <span class="min-w-0">{{ e.caption || e.file.split("/").pop() || EVIDENCE_META[e.kind].label }}<span v-if="e.internal" class="text-muted"> (internal)</span></span>
                    </li>
                  </ul>
                </section>
              </div>
            </li>
          </ul>
          <Button v-if="listed.length > shown" variant="ghost" size="xs" class="mt-2" @click="shown += PAGE">Show {{ Math.min(PAGE, listed.length - shown) }} more of {{ listed.length }}</Button>
        </div>
      </template>
      <p v-if="chosen.size > max" class="text-sm text-danger" role="alert">At most {{ max }} {{ noun }}s can be imported at a time.</p>
      <p v-if="error" class="text-sm text-danger [overflow-wrap:anywhere]" role="alert">{{ error }}</p>
    </fieldset>

    <template #footer>
      <span v-if="step === 'saving'" class="mr-auto text-xs tabular-nums text-muted" role="status">{{ done < total ? `Uploading ${done + 1} of ${plural(total, "file")}` : `Creating the ${noun}s` }}</span>
      <Button v-if="step === 'review'" variant="ghost" @click="reset">Choose other files</Button>
      <Button v-else variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="step === 'review' || step === 'saving'" variant="primary" icon="file-input" :loading="step === 'saving'" :disabled="!chosen.size || chosen.size > max || adding" @click="send">Import {{ plural(chosen.size, noun) }}</Button>
    </template>
  </Dialog>
</template>
