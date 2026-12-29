<script setup lang="ts">
import type { DocNode } from "@flawtrail/core";
import { ComponentInspector, FigureInspector, FlawtrailEditor, provideEditorEnv, useSelectedNode } from "@flawtrail/editor";
import { createRenderContext } from "@flawtrail/renderer";
import type { Editor } from "@tiptap/core";

// The editor inside LocalEditor, without live collaboration. Selecting a
// component or an image shows its properties beside the text.

const props = defineProps<{ content: DocNode; lang: string; numbered: boolean; placeholder?: string; compact?: boolean; label?: string }>();
const emit = defineEmits<{ update: [doc: DocNode]; ready: [editor: Editor] }>();

const { data: ws, load } = useWorkspace();
const registry = useComponentRegistry();
void load().catch(() => null);

const renderCtx = computed(() =>
  createRenderContext({ meta: { title: "Untitled", language: props.lang, status: "draft" }, fieldDefs: ws.value?.fields ?? [], components: registry.value, mode: "editor", missing: missingWithoutTheme }),
);
provideEditorEnv({
  components: registry,
  renderCtx,
  snippets: computed(() => ws.value?.snippets ?? []),
  assetUrl: lightAssetUrl,
  upload: async (file: File) => {
    const a = await uploadAsset(file, "image");
    return { assetId: a.id, src: a.url, width: a.width, height: a.height };
  },
  spelling: useSpelling().env,
  todoWords: computed(() => ws.value?.todoWords ?? []),
});

const editor = shallowRef<Editor | null>(null);
const selected = useSelectedNode(editor);
const inspecting = computed(() => (selected.value && ["componentBlock", "componentInline", "figure"].includes(selected.value.type) ? selected.value : null));
function onReady(e: Editor) {
  editor.value = e;
  emit("ready", e);
}
defineExpose({ editor });
</script>

<template>
  <div class="flex min-h-0 gap-6">
    <div class="min-w-0 flex-1">
      <FlawtrailEditor :content="content" :numbered="numbered" :lang="lang" :placeholder="placeholder" :compact="compact" :label="label" @ready="onReady" @update="(d) => emit('update', d)" />
    </div>
    <aside v-if="inspecting && editor" class="sticky top-4 hidden max-h-[calc(100vh-8rem)] w-72 shrink-0 self-start overflow-y-auto rounded-md border border-line bg-panel lg:block">
      <ComponentInspector v-if="inspecting.type !== 'figure'" :editor="editor" :node="inspecting" :field-defs="(ws?.fields as never)" />
      <FigureInspector v-else :editor="editor" :node="inspecting" />
    </aside>
  </div>
</template>
