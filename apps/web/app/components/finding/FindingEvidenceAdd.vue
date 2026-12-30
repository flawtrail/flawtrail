<script setup lang="ts">
import { EVIDENCE_ACCEPT, type EvidenceKind } from "@flawtrail/core";
import { Button, Checkbox, Icon, Segmented, TextArea, TextField } from "@flawtrail/ui";
import type { EvidenceForm } from "~/utils/finding-types";
import type FindingEvidenceText from "./FindingEvidenceText.vue";

// Add one piece of evidence: an HTTP exchange, tool output, plain text, or a
// screenshot or another file. Internal evidence stays with the team and never reaches the report.

/** `picked`: a file that was dropped or pasted on the page. */
const props = defineProps<{ findingId: string; kind?: EvidenceForm; picked?: File | null; retestId?: string | null; allowInternal?: boolean }>();
const emit = defineEmits<{ added: []; cancel: [] }>();

const { me } = useMe();
const kinds = [
  { label: "HTTP exchange", value: "http" as const, icon: "arrow-left-right" },
  { label: "Tool output", value: "text" as const, icon: "terminal" },
  { label: "Plain text", value: "note" as const, icon: "text" },
  { label: "Screenshot or file", value: "file" as const, icon: "image" },
];
const kind = ref<EvidenceForm>(props.kind ?? "http");
const caption = ref("");
const request = ref("");
const response = ref("");
const body = ref("");
const internal = ref(false);
const file = ref<File | null>(null);
const busy = ref(false);
const dragging = ref(false);
const picker = ref<HTMLInputElement | null>(null);
/** The upload, when it was made but could not be attached. */
let uploaded: string | null = null;

const ready = computed(() => (kind.value === "http" ? !!(request.value.trim() || response.value.trim()) : kind.value === "file" ? !!file.value : !!body.value.trim()));
const preview = computed(() => (file.value && file.value.type.startsWith("image/") ? URL.createObjectURL(file.value) : null));
watch(preview, (_n, old) => old && URL.revokeObjectURL(old));
onBeforeUnmount(() => {
  if (preview.value) URL.revokeObjectURL(preview.value);
  if (uploaded) discardUpload(uploaded);
});

function choose(f: File | null | undefined) {
  if (!f) return;
  if (me.value?.demo) return void toast.error(NO_UPLOADS);
  if (!evidenceKind(f)) return void toast.error(notEvidence(f.name));
  kind.value = "file";
  use(f);
  if (!caption.value) caption.value = f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 120);
}
function use(f: File) {
  if (uploaded) discardUpload(uploaded);
  uploaded = null;
  file.value = f;
}
async function markUp() {
  const f = await markUpFile(file.value!, { action: "Use this picture" });
  if (f) use(f);
}
watch(() => props.picked, choose, { immediate: true });
/** With a picture in it the form is higher than what is left of a small screen. */
const form = ref<HTMLElement | null>(null);
const intoView = () => props.picked && form.value?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
function onDrop(e: DragEvent) {
  dragging.value = false;
  choose(e.dataTransfer?.files?.[0]);
}

type Message = InstanceType<typeof FindingEvidenceText>;
const [requestEl, responseEl] = [ref<Message | null>(null), ref<Message | null>(null)];
const { on: strip } = useStripHttp();
/** Also for what is there already. */
watch(strip, (on) => [requestEl.value, responseEl.value].forEach((m) => (on ? m?.strip() : m?.putBack())));

async function save() {
  if (!ready.value || busy.value) return;
  busy.value = true;
  try {
    let assetId: string | null = null;
    let k: EvidenceKind = kind.value;
    if (kind.value === "file" && file.value) {
      const a = await uploadEvidence(file.value);
      assetId = uploaded = a.id;
      k = a.mime.startsWith("image/") ? "image" : "file";
    }
    await api(`/api/findings/${props.findingId}/evidence`, {
      method: "POST",
      body: { kind: k, caption: caption.value.trim(), request: k === "http" ? request.value : "", response: k === "http" ? response.value : "", body: k === "text" || k === "note" ? body.value : "", assetId, internal: internal.value, retestId: props.retestId ?? null },
    });
    uploaded = null;
    toast.success("Evidence added.");
    emit("added");
  } catch (e) {
    if (e instanceof Error && !("statusCode" in e)) toast.error(e.message);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form ref="form" class="scroll-my-3 @container flex flex-col gap-3 rounded-md border border-line bg-panel p-3" @submit.prevent="save" @keydown.esc.stop="emit('cancel')">
    <div v-if="!picked" class="flex flex-wrap items-center gap-2">
      <Segmented v-model="kind" size="xs" aria-label="Type of evidence" :options="kinds" />
    </div>
    <TextField v-model="caption" aria-label="Caption" placeholder="Caption, for example “Merchant A refunds merchant B's payment”" />

    <template v-if="kind === 'http'">
      <div class="grid gap-3 @2xl:grid-cols-2">
        <FindingEvidenceText ref="requestEl" v-model="request" label="Request" http editable :rows="9" placeholder="GET /api/invoices/1043 HTTP/1.1&#10;Host: …" />
        <FindingEvidenceText ref="responseEl" v-model="response" label="Response" http editable :rows="9" placeholder="HTTP/1.1 200 OK&#10;Content-Type: …" />
      </div>
      <Checkbox v-model="strip" label="Remove cookies and unnecessary headers when I paste" />
      <p class="text-xs text-faint">Other tokens and personal data aren't removed. Remove them yourself before you save.</p>
    </template>
    <TextArea v-else-if="kind === 'text'" v-model="body" label="Output" mono :rows="10" placeholder="Paste the relevant part of the tool output." />
    <TextArea v-else-if="kind === 'note'" v-model="body" label="Text" :rows="6" placeholder="What you saw or were told, or other evidence." />
    <div
      v-else
      :class="['grid min-h-28 place-items-center rounded-md border border-dashed px-4 py-5 text-center transition-colors', dragging ? 'border-accent bg-accent-soft' : 'border-line-strong']"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <div v-if="file" class="flex flex-col items-center gap-2">
        <img v-if="preview" :src="preview" alt="" class="max-h-40 rounded border border-line" @load="intoView" />
        <span v-else class="inline-flex items-center gap-1.5 text-sm text-ink-2"><Icon name="paperclip" :size="14" />{{ file.name }}</span>
        <div class="flex flex-wrap items-center justify-center gap-2">
          <Button v-if="canMarkUp(file)" size="xs" icon="eye-off" @click="markUp">Black out or mark up</Button>
          <TakePicture size="xs" variant="ghost" again @taken="choose" />
          <Button size="xs" variant="ghost" @click="picker?.click()">Choose another file</Button>
        </div>
      </div>
      <div v-else class="flex flex-col items-center gap-1.5 text-sm text-muted">
        <div class="hidden flex-wrap justify-center gap-2 pb-1 pointer-coarse:flex">
          <TakePicture @taken="choose" />
          <Button size="sm" variant="secondary" icon="paperclip" @click="picker?.click()">{{ $t("findings.camera.file") }}</Button>
        </div>
        <Icon name="image-plus" :size="20" class="text-faint pointer-coarse:hidden" />
        <span class="pointer-coarse:hidden">Drop a screenshot or another file here, or <button type="button" class="font-medium sk-link" @click="picker?.click()">choose a file</button>.</span>
        <span class="text-xs text-faint">Pictures and PDFs up to 25 MB. Text files such as .txt, .html, .py and .har, and network captures, up to 10 MB.</span>
      </div>
      <input ref="picker" type="file" :accept="EVIDENCE_ACCEPT" class="hidden" @change="choose(($event.target as HTMLInputElement).files?.[0])" />
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <Checkbox v-if="allowInternal !== false" v-model="internal" label="Internal: not in the report or visible to system owners" />
      <div class="ml-auto flex gap-3">
        <Button size="sm" variant="ghost" @click="emit('cancel')">Cancel</Button>
        <Button size="sm" variant="primary" type="submit" :loading="busy" :disabled="!ready">Add evidence</Button>
      </div>
    </div>
  </form>
</template>
