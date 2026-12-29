<script setup lang="ts">
import { computed, ref } from "vue";
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { Icon, Spinner, Tooltip, toast } from "@flawtrail/ui";
import { useEditorEnv } from "../context";
import { toolbarKeys } from "../ui/toolbar";

const props = defineProps(nodeViewProps);
const env = useEditorEnv();

const attrs = computed(() => props.node.attrs as { assetId: string | null; src: string | null; caption: string; alt: string; width: number; align: string });
const src = computed(() => (attrs.value.assetId ? env.assetUrl(attrs.value.assetId) : attrs.value.src || ""));
const editable = computed(() => props.editor.isEditable);
const uploading = ref(false);
const resizing = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const wrapper = ref<{ $el: HTMLElement } | null>(null);

function set(patch: Record<string, unknown>) {
  props.updateAttributes(patch);
}

async function upload(file: File) {
  if (!env.upload) return;
  uploading.value = true;
  try {
    const img = await env.upload(file);
    if (img) set({ assetId: img.assetId, src: null, alt: attrs.value.alt || file.name.replace(/\.[^.]+$/, "") });
  } catch (e) {
    toast.error("Couldn't upload the image", { description: e instanceof Error ? e.message : undefined });
  } finally {
    uploading.value = false;
  }
}

function onPick(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) void upload(f);
  (e.target as HTMLInputElement).value = "";
}

function onDropFile(e: DragEvent) {
  const f = e.dataTransfer?.files?.[0];
  if (f && f.type.startsWith("image/")) {
    e.preventDefault();
    e.stopPropagation();
    void upload(f);
  }
}

// Width handles: drag either edge; the figure stays aligned, width snaps to whole percent.
function startResize(e: PointerEvent, side: "left" | "right") {
  const figure = wrapper.value?.$el;
  const column = figure?.parentElement;
  if (!figure || !column) return;
  e.preventDefault();
  const colW = column.getBoundingClientRect().width;
  const startX = e.clientX;
  const startW = attrs.value.width;
  const factor = attrs.value.align === "center" ? 2 : 1;
  resizing.value = true;
  const move = (ev: PointerEvent) => {
    const dx = (ev.clientX - startX) * (side === "right" ? 1 : -1) * factor;
    const next = Math.round(Math.min(100, Math.max(15, startW + (dx / colW) * 100)));
    if (next !== attrs.value.width) set({ width: next });
  };
  const up = () => {
    resizing.value = false;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

const ALIGN = [
  { value: "left", icon: "align-left", label: "Align left" },
  { value: "center", icon: "align-center", label: "Centre" },
  { value: "right", icon: "align-right", label: "Align right" },
];
const WIDTHS = [33, 50, 75, 100];
</script>

<template>
  <NodeViewWrapper
    ref="wrapper"
    as="figure"
    class="sk-figure sk-ed-figure"
    :data-align="attrs.align"
    :data-selected="selected || undefined"
    :data-resizing="resizing || undefined"
    :style="{ width: `${attrs.width}%` }"
    data-drag-handle
    @dragover.prevent
    @drop="onDropFile"
  >
    <div class="sk-ed-figure-media" contenteditable="false">
      <img v-if="src" :src="src" :alt="attrs.alt" draggable="false" />
      <button v-else type="button" class="sk-ed-figure-empty" :disabled="!editable || !env.upload" @click="fileInput?.click()">
        <Spinner v-if="uploading" :size="16" />
        <Icon v-else name="image-plus" :size="20" />
        <span>{{ uploading ? "Uploading…" : env.upload ? "Choose an image or drop one here" : "No image" }}</span>
      </button>
      <template v-if="editable && src">
        <span class="sk-ed-handle" data-side="left" @pointerdown="startResize($event, 'left')" />
        <span class="sk-ed-handle" data-side="right" @pointerdown="startResize($event, 'right')" />
        <span v-if="resizing" class="sk-ed-figure-width">{{ attrs.width }} %</span>
      </template>
      <div v-if="editable && selected && src" class="sk-ed-float sk-ed-figure-bar" role="toolbar" aria-label="Image" @keydown="toolbarKeys(editor, $event)">
        <Tooltip v-for="a in ALIGN" :key="a.value" :content="a.label">
          <button type="button" class="sk-ed-tb" :aria-label="a.label" :aria-pressed="attrs.align === a.value" @click="set({ align: a.value })">
            <Icon :name="a.icon" :size="15" />
          </button>
        </Tooltip>
        <span class="sk-ed-tb-sep" />
        <button v-for="w in WIDTHS" :key="w" type="button" class="sk-ed-tb sk-ed-tb-text" :aria-pressed="attrs.width === w" :aria-label="w === 100 ? 'Full width' : `${w} % of the width`" @click="set({ width: w })">
          {{ w === 100 ? "Full" : `${w} %` }}
        </button>
        <span class="sk-ed-tb-sep" />
        <Tooltip content="Replace image">
          <button type="button" class="sk-ed-tb" aria-label="Replace image" :disabled="!env.upload" @click="fileInput?.click()"><Icon name="replace" :size="15" /></button>
        </Tooltip>
        <Tooltip content="Remove">
          <button type="button" class="sk-ed-tb" aria-label="Remove" @click="deleteNode()"><Icon name="trash-2" :size="15" /></button>
        </Tooltip>
      </div>
      <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" hidden @change="onPick" />
    </div>
    <figcaption :data-empty="!attrs.caption || undefined" contenteditable="false">
      <input
        v-if="editable"
        class="sk-ed-caption"
        :value="attrs.caption"
        placeholder="Add a caption"
        aria-label="Caption"
        @input="set({ caption: ($event.target as HTMLInputElement).value })"
        @keydown.stop
        @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
      />
      <template v-else>{{ attrs.caption }}</template>
    </figcaption>
  </NodeViewWrapper>
</template>
