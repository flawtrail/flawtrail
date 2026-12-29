<script setup lang="ts">
import { computed } from "vue";
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { componentTitle } from "@flawtrail/core";
import { ComponentHost } from "@flawtrail/renderer";
import { Icon } from "@flawtrail/ui";
import { useEditorEnv } from "../context";

// A block component in the editor: the real component, rendered with the
// document's theme exactly as it will print, plus a quiet label for
// selecting and dragging. Its props are edited in the properties panel.

const props = defineProps(nodeViewProps);
const env = useEditorEnv();
const name = computed(() => String(props.node.attrs.name ?? ""));
const def = computed(() => env.components.value.find((c) => c.name === name.value));

function select() {
  if (typeof props.getPos !== "function") return;
  const pos = props.getPos();
  if (typeof pos === "number") props.editor.chain().setNodeSelection(pos).run();
}
</script>

<template>
  <NodeViewWrapper class="sk-cmp sk-ed-cmp" :data-name="name" :data-selected="selected || undefined">
    <div class="sk-ed-cmp-label" contenteditable="false" data-drag-handle @mousedown="select">
      <Icon :name="def?.icon ?? 'puzzle'" :size="12" />
      <span>{{ def?.label ?? componentTitle(name) }}</span>
    </div>
    <div class="sk-ed-cmp-body" contenteditable="false" @dblclick="select">
      <ComponentHost :name="name" :props="(node.attrs.props as Record<string, unknown>) ?? {}" :inline="false" :ctx="env.renderCtx.value" />
    </div>
  </NodeViewWrapper>
</template>
