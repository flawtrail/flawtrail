<script setup lang="ts">
import type { FieldDefinition } from "@flawtrail/core";
import { ComponentInspector, FigureInspector, type SelectedNode } from "@flawtrail/editor";
import type { Editor } from "@tiptap/core";
import { Button } from "@flawtrail/ui";

// What can be set on the component or image that is selected in a section.
defineProps<{ editor: Editor; node: SelectedNode; section: string; fieldDefs: FieldDefinition[]; source?: { href: string }; busy?: boolean }>();
defineEmits<{ refresh: [] }>();
</script>

<template>
  <div>
    <p class="truncate border-b border-line px-4 py-2 text-xs text-muted">{{ $t("writing.block.inSection", { section }) }}</p>
    <div v-if="source && node.type === 'figure'" class="flex flex-wrap items-center gap-2 px-4 pt-3">
      <a class="text-sm text-accent" target="_blank" rel="noopener" :href="source.href">{{ $t('plugins.documents.edit') }}</a>
      <Button icon="refresh-cw" size="xs" :loading="busy" @click="$emit('refresh')">{{ $t('plugins.documents.refresh') }}</Button>
    </div>
    <FigureInspector v-if="node.type === 'figure'" :editor="editor" :node="node" />
    <ComponentInspector v-else :editor="editor" :node="node" :field-defs="fieldDefs" />
  </div>
</template>
