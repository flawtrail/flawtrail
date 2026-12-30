<script setup lang="ts">
import { Button, Icon, Menu, Spinner, type MenuEntry } from "@flawtrail/ui";
import type { EvidenceForm, FindingEvidence } from "~/utils/finding-types";

// The finding's evidence: what proves it. Testers paste a screenshot
// anywhere on the page (outside a text field), drop a file here, take a picture
// with a phone, or add an HTTP exchange, tool output or plain text. One file waits in the
// form, where something in it can be blacked out before it is uploaded; several are uploaded at once.
// Retest evidence is shown under its retest.

const props = defineProps<{ findingId: string; evidence: FindingEvidence[]; canEdit: boolean; canSeeInternal: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const items = computed(() => props.evidence.filter((e) => !e.retestId));
const adding = ref<EvidenceForm | null>(null);
const picked = shallowRef<File | null>(null);
const uploading = ref(0);
const dragging = ref(false);

const { me } = useMe();
const addMenu = computed<MenuEntry[]>(() => [
  { label: "HTTP request and response", icon: "arrow-left-right", onSelect: () => (adding.value = "http") },
  { label: "Tool output", icon: "terminal", onSelect: () => (adding.value = "text") },
  { label: "Plain text", icon: "text", onSelect: () => (adding.value = "note") },
  { label: "Screenshot or file", icon: "image", disabled: !!me.value?.demo, description: me.value?.demo ? NO_UPLOADS : undefined, onSelect: () => (adding.value = "file") },
]);

async function addFiles(files: File[]) {
  if (me.value?.demo && files.length) return void toast.error(NO_UPLOADS);
  const ok = files.filter(evidenceKind);
  const other = files.find((f) => !evidenceKind(f));
  if (other) toast.error(notEvidence(other.name));
  if (!ok.length) return;
  if (ok.length === 1) {
    picked.value = ok[0]!;
    adding.value = "file";
    return;
  }
  let added = 0;
  for (const f of ok) {
    uploading.value++;
    try {
      const a = await uploadEvidence(f);
      await api(`/api/findings/${props.findingId}/evidence`, { method: "POST", body: { kind: a.mime.startsWith("image/") ? "image" : "file", assetId: a.id, caption: "" } });
      added++;
    } catch (e) {
      if (e instanceof Error && !("statusCode" in e)) toast.error(`Couldn't add ${f.name}`, { description: e.message });
    } finally {
      uploading.value--;
    }
  }
  if (added) toast.success(`${plural(added, "file")} added.`);
  emit("changed");
}

function close() {
  adding.value = null;
  picked.value = null;
}

function onPaste(e: ClipboardEvent) {
  // A dialog in front has its own use for what is pasted.
  if (!props.canEdit || isWriting(e.target) || hasOverlay()) return;
  const files = [...(e.clipboardData?.files ?? [])];
  if (!files.length) return;
  e.preventDefault();
  void addFiles(files);
}
onMounted(() => window.addEventListener("paste", onPaste));
onBeforeUnmount(() => window.removeEventListener("paste", onPaste));
function onDrop(e: DragEvent) {
  dragging.value = false;
  if (props.canEdit) void addFiles([...(e.dataTransfer?.files ?? [])]);
}

async function move(index: number, dir: -1 | 1) {
  const list = [...items.value];
  const j = index + dir;
  if (j < 0 || j >= list.length) return;
  [list[index], list[j]] = [list[j]!, list[index]!];
  // Renumber everything; evidence lists are short.
  await Promise.all(list.map((e, i) => api(`/api/evidence/${e.id}`, { method: "PATCH", body: { order: i + 1 } })));
  emit("changed");
}
</script>

<template>
  <section
    aria-label="Evidence"
    :class="['relative rounded-md transition-shadow', dragging && 'ring-2 ring-accent ring-offset-4 ring-offset-bg']"
    @dragover.prevent="canEdit && (dragging = true)"
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <div class="flex h-7 items-center gap-2">
      <h2 class="text-[0.8125rem] font-semibold text-ink">Evidence</h2>
      <span v-if="items.length" class="text-xs tabular-nums text-faint">{{ items.length }}</span>
      <Spinner v-if="uploading" :size="13" />
      <span class="flex-1" />
      <TakePicture v-if="canEdit && !adding && !me?.demo" size="xs" variant="ghost" @taken="addFiles([$event])" />
      <Menu v-if="canEdit && !adding" :items="addMenu" placement="bottom-end" width="w-60">
        <Button variant="ghost" size="xs" icon="plus">Add</Button>
      </Menu>
    </div>

    <FindingEvidenceAdd v-if="adding" class="mt-1.5" :finding-id="findingId" :kind="adding" :picked="picked" :allow-internal="canSeeInternal" @added="close(), emit('changed')" @cancel="close" />

    <div v-if="items.length" class="mt-1.5 flex flex-col gap-5">
      <FindingEvidenceItem
        v-for="(e, i) in items"
        :key="e.id"
        :item="e"
        :can-edit="canEdit"
        :first="i === 0"
        :last="i === items.length - 1"
        @changed="emit('changed')"
        @move="(d) => move(i, d)"
      />
    </div>
    <button
      v-else-if="canEdit && !adding"
      type="button"
      class="mt-1.5 flex w-full items-center gap-3 rounded-md border border-dashed border-line-strong px-3 py-3 text-left text-sm text-muted hover:border-accent hover:text-ink"
      @click="adding = 'http'"
    >
      <Icon name="paperclip" :size="16" class="shrink-0 text-faint" />
      <span v-if="me?.demo">Add an HTTP exchange, the output of a tool or plain text. Screenshots can't be uploaded in the demo.</span>
      <template v-else>
        <span class="pointer-coarse:hidden">Paste a screenshot anywhere on this page, drop a file here, or add an HTTP exchange or text.</span>
        <span class="hidden pointer-coarse:inline">{{ $t("findings.camera.none") }}</span>
      </template>
    </button>
    <p v-else-if="!adding" class="py-1 text-sm text-faint">No evidence attached.</p>
  </section>
</template>
