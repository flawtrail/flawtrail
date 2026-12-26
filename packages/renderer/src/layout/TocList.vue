<script setup lang="ts">
import { computed } from "vue";
import { docOutline, type DocNode } from "@flawtrail/core";
import type { RenderContext } from "../context";

// Contents. Page numbers are placeholders the paginator fills in once the body
// has been laid out (each slot is sized for three digits so filling them
// never reflows the list).
const props = defineProps<{ doc: DocNode | null; ctx: RenderContext; pages?: Record<string, number> }>();
const entries = computed(() => docOutline(props.doc, props.ctx.tokens.toc.depth).filter((o) => o.text));
defineExpose({ entries });
</script>

<template>
  <div class="sk-toc-title" role="heading" aria-level="1">{{ ctx.t("contents") }}</div>
  <ol class="sk-toc-list">
    <li v-for="e in entries" :key="e.id" class="sk-toc-entry" :data-level="e.level">
      <a :href="`#${e.id}`">
        <span v-if="ctx.tokens.typography.numberedHeadings && e.level <= 3" class="sk-toc-num">{{ e.number }}</span>
        <span class="sk-toc-text">{{ e.text }}</span>
        <span class="sk-toc-leader" aria-hidden="true" />
        <span class="sk-toc-page" :data-for="e.id">{{ pages?.[e.id] ?? "" }}</span>
      </a>
    </li>
  </ol>
</template>
