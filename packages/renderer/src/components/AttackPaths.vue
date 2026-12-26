<script setup lang="ts">
import type { RenderContext } from "../context";

// Stands in for every attack path. composeReport() expands it into a heading
// and an `attack-path` block for each, so this only shows where the block
// isn't expanded: the section editor and its preview.
defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
</script>

<template>
  <div class="sk-c-finding-details">
    <p class="sk-c-empty">{{ ctx.t(ctx.report.attackPaths.length ? "attackPathsHere" : "noAttackPaths") }}</p>
    <ol v-if="ctx.report.attackPaths.length" class="sk-c-finding-details-list">
      <li v-for="(x, i) in ctx.report.attackPaths" :key="x.id"><span class="sk-c-ref">{{ i + 1 }}</span> {{ x.title }}</li>
    </ol>
  </div>
</template>
