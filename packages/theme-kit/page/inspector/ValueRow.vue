<script setup lang="ts">
import type { Value } from "../../src/inspection";

defineProps<{ value: Value }>();
</script>

<template>
  <details v-if="value.items.length || value.more" class="min-w-0">
    <summary class="cursor-pointer py-0.5 [overflow-wrap:anywhere]"><span class="text-(--sk-code-name)">{{ value.name }}</span> <span class="text-muted">{{ value.text }}</span></summary>
    <div class="ml-1.5 border-l border-line pl-2.5">
      <ValueRow v-for="(v, i) in value.items" :key="i" :value="v" />
      <p v-if="value.more" class="py-0.5 text-muted">{{ value.more }} more not shown</p>
    </div>
  </details>
  <p v-else class="py-0.5 pl-3.5 [overflow-wrap:anywhere]"><span class="text-(--sk-code-name)">{{ value.name }}</span>: <span :class="value.kind === 'text' ? 'text-(--sk-code-string)' : value.kind === 'nothing' ? 'text-muted' : 'text-(--sk-code-number)'">{{ value.kind === "text" ? `“${value.text}”` : value.text }}</span></p>
</template>
