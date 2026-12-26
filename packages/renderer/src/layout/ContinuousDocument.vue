<script setup lang="ts">
import type { DocNode } from "@flawtrail/core";
import type { RenderContext } from "../context";
import DocumentBody from "./DocumentBody";
import DocumentRoot from "./DocumentRoot.vue";

// The body on one continuous sheet (read-only views, diffs, thumbnails).
defineProps<{ doc: DocNode | null; ctx: RenderContext }>();
</script>

<template>
  <DocumentRoot :ctx="ctx">
    <div class="sk-sheet">
      <DocumentBody :doc="doc" :ctx="ctx" />
    </div>
  </DocumentRoot>
</template>
