<script setup lang="ts">
import type { FieldDefinition } from "@flawtrail/core";
import { ComponentInspector, FigureInspector, type SelectedNode } from "@flawtrail/editor";
import type { Editor } from "@tiptap/core";

// What can be set on the component or image that is selected in a section.
defineProps<{ editor: Editor; node: SelectedNode; section: string; fieldDefs: FieldDefinition[] }>();
</script>

<template>
  <div>
    <p class="truncate border-b border-line px-4 py-2 text-xs text-muted">{{ $t("writing.block.inSection", { section }) }}</p>
    <FigureInspector v-if="node.type === 'figure'" :editor="editor" :node="node" />
    <ComponentInspector v-else :editor="editor" :node="node" :field-defs="fieldDefs" />
  </div>
</template>
