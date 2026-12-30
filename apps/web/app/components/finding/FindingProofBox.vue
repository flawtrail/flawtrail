<script setup lang="ts">
import { EVIDENCE_ACCEPT, EVIDENCE_META, PROOF_MAX } from "@flawtrail/core";
import { Button, Icon } from "@flawtrail/ui";

// One box for proof: paste or drop requests, tool output, screenshots and
// other files, or choose them. Nothing is uploaded until the form around it saves.
// The form owns the items; it calls `flush` before it reads them, and passes
// its own paste events on so a screenshot can be pasted anywhere in it.

const props = withDefaults(defineProps<{ label: string; maxImages?: number; /** About a file the assistant can't read. */ unreadNote?: string; disabled?: boolean }>(), { maxImages: PROOF_MAX, unreadNote: "", disabled: false });
const items = defineModel<ProofItem[]>({ required: true });
const pasted = defineModel<string>("text", { default: "" });
const emit = defineEmits<{ error: [message: string] }>();

const id = useId();
const picker = ref<HTMLInputElement | null>(null);
const dragging = ref(false);

function add(item: ProofItem) {
  const refuse = (message: string) => {
    forgetProof([item]);
    throw new Error(message);
  };
  if (items.value.length >= PROOF_MAX) refuse(`Use up to ${PROOF_MAX} pieces of evidence.`);
  if (item.kind === "image" && items.value.filter((p) => p.kind === "image").length >= props.maxImages) refuse(`Use up to ${props.maxImages} screenshots.`);
  items.value = [...items.value, item];
}
async function addFiles(files: Iterable<File>) {
  if (props.disabled) return;
  emit("error", "");
  for (const f of files) {
    try {
      add(await proofFromFile(f));
      // The new list reaches us through the parent.
      await nextTick();
    } catch (e) {
      emit("error", (e as Error).message);
    }
  }
}
function addText(text: string): boolean {
  if (!text.trim()) return true;
  emit("error", "");
  try {
    add(proofFromText(text));
    return true;
  } catch (e) {
    emit("error", (e as Error).message);
    return false;
  }
}
/** Text that was typed rather than pasted becomes proof too. False when it can't be used. */
function flush(): boolean {
  if (!addText(pasted.value)) return false;
  pasted.value = "";
  return true;
}
/** Files on the clipboard, wherever in the form they are pasted. */
function pasteFiles(e: ClipboardEvent) {
  const files = [...(e.clipboardData?.files ?? [])];
  if (!files.length) return;
  e.preventDefault();
  void addFiles(files);
}
defineExpose({ flush, pasteFiles });

function onPaste(e: ClipboardEvent) {
  const text = e.clipboardData?.getData("text/plain") ?? "";
  // Into a half-written line it is just typing.
  if (e.clipboardData?.files.length || pasted.value.trim() || !text.trim()) return;
  if (addText(text)) e.preventDefault();
}
function onDrop(e: DragEvent) {
  dragging.value = false;
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length) void addFiles(files);
  else if (!props.disabled) addText(e.dataTransfer?.getData("text/plain") ?? "");
}
function choose(e: Event) {
  const el = e.target as HTMLInputElement;
  void addFiles([...(el.files ?? [])]);
  el.value = "";
}
async function markUp(p: ProofItem) {
  const file = await markUpFile(p.file!, { action: "Use this picture" });
  if (file) items.value = items.value.map((x) => (x.id === p.id ? withPicture(x, file) : x));
}
function remove(p: ProofItem) {
  if (p.assetId) discardUpload(p.assetId);
  forgetProof([p]);
  items.value = items.value.filter((x) => x.id !== p.id);
}
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <label :for="id" class="text-sm font-medium text-ink">{{ label }}</label>
    <div
      :class="['overflow-hidden rounded-md border transition-colors focus-within:border-accent', dragging ? 'border-accent bg-accent-soft' : 'border-edge bg-panel']"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <ul v-if="items.length" class="divide-y divide-line border-b border-line" aria-label="Added evidence">
        <li v-for="p in items" :key="p.id" class="flex items-center gap-2.5 px-3 py-2">
          <img v-if="p.preview" :src="p.preview" alt="" class="h-9 w-14 shrink-0 rounded border border-line object-cover" />
          <Icon v-else :name="EVIDENCE_META[p.kind].icon" :size="15" class="shrink-0 text-muted" />
          <span class="min-w-0 flex-1">
            <span :class="['block truncate text-ink', p.kind === 'image' || p.kind === 'file' ? 'text-sm' : 'font-mono text-xs']">{{ proofLabel(p) }}</span>
            <span v-if="p.kind === 'file' && !p.body && unreadNote" class="block text-xs text-muted">{{ unreadNote }}</span>
          </span>
          <Button v-if="canMarkUp(p.file)" size="xs" variant="ghost" icon="eye-off" :disabled="disabled" :aria-label="`Black out or mark up ${proofLabel(p)}`" @click="markUp(p)">Black out</Button>
          <Button size="xs" variant="ghost" square icon="x" :disabled="disabled" :aria-label="`Remove ${proofLabel(p)}`" @click="remove(p)" />
        </li>
      </ul>
      <textarea
        :id="id"
        v-model="pasted"
        :disabled="disabled"
        :rows="items.length ? 2 : 4"
        class="block w-full resize-none bg-transparent px-3 py-2 font-mono text-xs leading-relaxed text-ink outline-none placeholder:font-sans placeholder:text-sm placeholder:text-faint"
        :placeholder="items.length ? 'Paste or drop more' : 'Paste requests, responses, tool output or screenshots, or drop files here'"
        @paste="onPaste"
      />
      <div class="flex items-center px-2 pb-2">
        <TakePicture size="xs" variant="ghost" :disabled="disabled" @taken="addFiles([$event])" />
        <Button size="xs" variant="ghost" icon="paperclip" :disabled="disabled" @click="picker?.click()">Choose files</Button>
        <input ref="picker" type="file" multiple :accept="EVIDENCE_ACCEPT" class="hidden" tabindex="-1" aria-hidden="true" @change="choose" />
      </div>
    </div>
  </div>
</template>
