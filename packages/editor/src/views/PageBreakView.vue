<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";

defineProps(nodeViewProps);
</script>

<template>
  <NodeViewWrapper class="sk-ed-pagebreak" :data-selected="selected || undefined" contenteditable="false" data-page-break>
    <span>Page break</span>
  </NodeViewWrapper>
</template>
