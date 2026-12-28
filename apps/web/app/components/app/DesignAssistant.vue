<script setup lang="ts">
// "Describe it" for the theme and component designers: a panel beside the
// preview. Shows the assistant's progress, hands over a finished proposal and
// asks to keep or discard it. The page decides what showing, keeping and
// discarding mean. Closing it discards what wasn't kept. Files that go with
// the request stay here for the next one; only a picture that a proposal uses
// is uploaded.

const props = defineProps<{
  /** Where to send the request. */
  url: string;
  /** Sent along with the request, read when it is sent. */
  body?: () => Record<string, unknown>;
  /** Runs first, such as saving the draft the server works on. */
  before?: () => Promise<unknown>;
  placeholder: string;
  /** What people can add files for. */
  filesHint: string;
  /** What leaves for the AI provider, in a sentence. */
  sends: string;
}>();
const emit = defineEmits<{ propose: [result: unknown]; keep: []; discard: []; close: [] }>();

/** True from the request until the proposal is kept or discarded. */
const active = defineModel<boolean>("active", { default: false });

const request = ref("");
const phase = ref<"ask" | "busy" | "proposed">("ask");
const status = ref("");
const summary = ref("");
const error = ref("");
const files = ref<DesignFile[]>([]);
const reading = ref(false);
const problem = computed(() => filesProblem(files.value));
const ready = computed(() => request.value.trim().length >= 3 && !problem.value && !reading.value);
let abort: AbortController | null = null;
watch(phase, (p) => (active.value = p !== "ask"));

// ── Files ───────────────────────────────────────────────────────────
const picker = ref<HTMLInputElement | null>(null);
const dragging = ref(false);
async function addFiles(list: Iterable<File> | null | undefined) {
  const added = [...(list ?? [])];
  if (!added.length || phase.value !== "ask") return;
  error.value = "";
  reading.value = true;
  for (const f of added) {
    try {
      files.value.push(await readDesignFile(f));
    } catch (e) {
      error.value = (e as Error).message;
    }
  }
  reading.value = false;
}
function choose(e: Event) {
  const el = e.target as HTMLInputElement;
  void addFiles(el.files);
  el.value = "";
}
function onDrop(e: DragEvent) {
  dragging.value = false;
  void addFiles(e.dataTransfer?.files);
}
function onPaste(e: ClipboardEvent) {
  if (!e.clipboardData?.files.length) return;
  e.preventDefault();
  void addFiles(e.clipboardData.files);
}
function removeFile(f: DesignFile) {
  forgetDesignFiles([f]);
  files.value = files.value.filter((x) => x.id !== f.id);
  error.value = "";
}

// ── Asking ──────────────────────────────────────────────────────────
async function ask() {
  if (phase.value === "busy" || !ready.value) return;
  const controller = (abort = new AbortController());
  phase.value = "busy";
  status.value = "Starting";
  error.value = "";
  try {
    if ((await props.before?.()) === false) throw new Error("Your latest changes couldn't be saved. Try again.");
    if (files.value.length) status.value = "Reading the files";
    const uploads = await designUploads(files.value);
    const attachments = uploads.map(({ file: _, ...picture }) => picture);
    let done = false;
    for await (const e of postEvents(props.url, { ...props.body?.(), request: request.value, attachments }, controller.signal)) {
      if (e.type === "status") status.value = String(e.data.text);
      else if (e.type === "done") {
        summary.value = String(e.data.summary ?? "");
        const proposal = await placePictures(e.data.result, uploads);
        controller.signal.throwIfAborted();
        done = true;
        emit("propose", proposal);
      }
    }
    if (!done) throw new Error("The connection was lost. Try again.");
    phase.value = "proposed";
  } catch (e) {
    phase.value = "ask";
    if (!controller.signal.aborted) error.value = errorMessage(e, "The assistant couldn't answer.");
  }
}
function decide(keep: boolean) {
  if (keep) {
    emit("keep");
    request.value = "";
  } else emit("discard");
  phase.value = "ask";
}
onBeforeUnmount(() => {
  abort?.abort();
  if (phase.value === "proposed") emit("discard");
  forgetDesignFiles(files.value);
  active.value = false;
});
</script>

<template>
  <section
    :class="['flex min-h-0 shrink-0 flex-col transition-colors', dragging ? 'bg-accent-soft' : 'bg-panel']"
    aria-label="Design assistant"
    @dragover.prevent="dragging = phase === 'ask'"
    @dragleave="dragging = false"
    @drop.prevent="onDrop"
  >
    <header class="flex h-10 shrink-0 items-center gap-2 border-b border-line pr-2 pl-4">
      <Icon name="sparkles" :size="15" class="text-accent" />
      <h2 class="flex-1 text-sm font-semibold text-ink">Design assistant</h2>
      <Button size="sm" variant="ghost" square icon="x" aria-label="Close the assistant" @click="emit('close')" />
    </header>
    <div class="sk-scroll min-h-0 flex-1 overflow-y-auto p-4">
      <div v-if="phase === 'proposed'" class="flex flex-col gap-4">
        <div class="rounded-md bg-sunken px-3 py-2 text-sm text-ink-2 [overflow-wrap:anywhere]">
          <p class="whitespace-pre-line">{{ request }}</p>
          <p v-for="f in files" :key="f.id" class="mt-1 flex items-center gap-1.5 text-xs text-muted"><Icon name="paperclip" :size="12" class="shrink-0" /><span class="truncate">{{ f.name }}</span></p>
        </div>
        <div role="status">
          <p class="text-sm text-ink [overflow-wrap:anywhere]">{{ summary || "Here is a suggestion." }}</p>
          <p class="mt-1.5 text-xs text-muted">You can see it in the preview. Nothing changes until you accept.</p>
        </div>
        <div class="flex justify-end gap-2">
          <Button size="sm" variant="ghost" @click="decide(false)">Discard</Button>
          <Button size="sm" variant="primary" @click="decide(true)">Accept</Button>
        </div>
      </div>
      <form v-else class="flex flex-col gap-3" @submit.prevent="ask">
        <TextArea v-model="request" :rows="4" :placeholder="placeholder" label="Describe what you want" :disabled="phase === 'busy'" autofocus @keydown.ctrl.enter="ask" @keydown.meta.enter="ask" @paste="onPaste" />
        <div>
          <ul v-if="files.length" class="mb-2 divide-y divide-line rounded-md border border-line" aria-label="Added files">
            <li v-for="f in files" :key="f.id" class="flex items-center gap-2.5 py-2 pr-1.5 pl-2.5">
              <img :src="f.preview" alt="" class="sk-checker h-10 w-12 shrink-0 rounded border border-line object-contain" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm text-ink" :title="f.name">{{ f.name }}</p>
                <label v-if="f.pages && f.pages > 1" class="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                  Pages
                  <input v-model="f.range" :disabled="phase === 'busy'" :aria-label="`Pages of ${f.name}`" class="h-6 w-16 min-w-0 rounded border border-line-strong bg-panel px-1.5 text-xs text-ink outline-none focus:border-accent" />
                  of {{ f.pages }}
                </label>
              </div>
              <Button size="xs" variant="ghost" square icon="x" :disabled="phase === 'busy'" :aria-label="`Remove ${f.name}`" @click="removeFile(f)" />
            </li>
          </ul>
          <Button size="xs" variant="secondary" icon="paperclip" :loading="reading" :disabled="phase === 'busy'" @click="picker?.click()">Add files</Button>
          <p v-if="!files.length" class="mt-1.5 text-xs text-muted">{{ filesHint }}</p>
          <input ref="picker" type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,application/pdf" class="hidden" tabindex="-1" aria-hidden="true" @change="choose" />
        </div>
        <p v-if="error || problem" role="alert" class="text-xs text-danger">{{ error || problem }}</p>
        <p v-if="phase === 'busy'" role="status" class="flex items-center gap-1.5 text-xs text-muted"><Spinner :size="11" />{{ status }}. This can take a few minutes.</p>
        <p v-else class="text-xs text-muted">{{ sends }}</p>
        <div class="flex justify-end">
          <Button v-if="phase === 'busy'" size="sm" variant="secondary" @click="abort?.abort()">Stop</Button>
          <Button v-else size="sm" variant="primary" type="submit" shortcut="Mod+Enter" :disabled="!ready">Create</Button>
        </div>
      </form>
    </div>
  </section>
</template>
