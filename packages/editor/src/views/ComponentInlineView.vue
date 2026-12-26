<script setup lang="ts">
import { computed } from "vue";
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { ComponentHost } from "@flawtrail/renderer";
import { useEditorEnv } from "../context";

const props = defineProps(nodeViewProps);
const env = useEditorEnv();
const name = computed(() => String(props.node.attrs.name ?? ""));
</script>

<template>
  <NodeViewWrapper as="span" class="sk-ed-cmp-inline" :data-selected="selected || undefined" contenteditable="false">
    <ComponentHost :name="name" :props="(node.attrs.props as Record<string, unknown>) ?? {}" :inline="true" :ctx="env.renderCtx.value" />
  </NodeViewWrapper>
</template>
