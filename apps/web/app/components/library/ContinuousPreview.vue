<script setup lang="ts">
import type { DocNode } from "@flawtrail/core";
import { ContinuousDocument, createRenderContext } from "@flawtrail/renderer";

// Read-only rendering of a fragment (snippets for people who can't edit them).
const props = defineProps<{ doc: DocNode }>();
const { data: ws } = useWorkspace();
const registry = useComponentRegistry();
const ctx = computed(() => createRenderContext({ fieldDefs: ws.value?.fields ?? [], components: registry.value, mode: "preview", missing: missingWithoutTheme }));
</script>

<template>
  <div class="py-4">
    <ContinuousDocument :doc="props.doc" :ctx="ctx" />
  </div>
</template>
