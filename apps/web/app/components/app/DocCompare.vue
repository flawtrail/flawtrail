<script setup lang="ts">
import type { DiffRow } from "@flawtrail/core";

// Two versions of one text, paragraph by paragraph. `all` shows the ones that are the same too.
defineProps<{ rows: DiffRow[]; all?: boolean }>();
</script>

<template>
  <!-- Code keeps its lines. -->
  <div class="flex flex-col gap-1 whitespace-pre-wrap pl-3.5 text-sm leading-relaxed [overflow-wrap:anywhere]">
    <template v-for="(r, i) in rows" :key="i">
      <div v-if="r.kind === 'same'" v-show="all" class="text-muted">{{ r.block.text }}</div>
      <div v-else-if="r.kind === 'added'" class="sk-cmp-add">{{ r.block.text || $t("findings.changes.empty") }}</div>
      <div v-else-if="r.kind === 'removed'" class="sk-cmp-del">{{ r.block.text || $t("findings.changes.empty") }}</div>
      <div v-else class="sk-cmp-chg">
        <component :is="p.added ? 'ins' : p.removed ? 'del' : 'span'" v-for="(p, j) in r.parts" :key="j" :class="p.added ? 'sk-diff-add' : p.removed ? 'sk-diff-del' : ''">{{ p.value }}</component>
      </div>
    </template>
  </div>
</template>
