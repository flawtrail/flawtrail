<script setup lang="ts">
import { DEFAULT_THEME_TOKENS, type DocNode } from "@flawtrail/core";
import { DocumentBody, DocumentRoot, createRenderContext } from "@flawtrail/renderer";
import type { Editor } from "@tiptap/core";

// An editor for the text of a finding template or a snippet. Edits stay here and
// are emitted; the owner saves them. The editor is big and only runs in a
// browser, so the text comes with the page, in the same place and type, and the
// editor takes over once it has loaded.

const props = withDefaults(
  defineProps<{
    content: DocNode;
    lang?: string;
    placeholder?: string;
    numbered?: boolean;
    compact?: boolean;
    /** Accessible name of the editing area. */
    label?: string;
  }>(),
  { lang: "en", numbered: true },
);
const emit = defineEmits<{ update: [doc: DocNode]; ready: [editor: Editor] }>();

const Live = shallowRef<typeof import("./LocalEditorLive.vue").default | null>(null);
onMounted(async () => (Live.value = await loadPart(async () => (await import("./LocalEditorLive.vue")).default)));

const { data: ws } = useWorkspace();
const components = useComponentRegistry();
const ctx = computed(() =>
  createRenderContext({
    tokens: { ...DEFAULT_THEME_TOKENS, typography: { ...DEFAULT_THEME_TOKENS.typography, numberedHeadings: props.numbered } },
    meta: { language: props.lang },
    fieldDefs: ws.value?.fields ?? [],
    components: components.value,
    mode: "preview",
    missing: missingWithoutTheme,
  }),
);
</script>

<template>
  <component :is="Live" v-if="Live" v-bind="props" @ready="(e: Editor) => emit('ready', e)" @update="(d: DocNode) => emit('update', d)" />
  <DocumentRoot v-else :ctx="ctx" class="sk-ed" :data-compact="compact || undefined" aria-busy="true">
    <DocumentBody class="sk-ed-content" :doc="content" :ctx="ctx" />
  </DocumentRoot>
</template>
