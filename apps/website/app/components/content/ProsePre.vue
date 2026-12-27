<script setup lang="ts">
import { Copy } from "@lucide/vue";

// Code in a guide. The guide itself has no script: CodeCopier around it hears the button.
defineProps<{ code?: string; language?: string; filename?: string; highlights?: number[]; meta?: string; class?: string }>();
</script>

<template>
  <div class="site-code">
    <pre :class="$props.class" tabindex="0"><slot /></pre>
    <button type="button" data-copy class="sk-icon-button m-1.5" aria-label="Copy this"><Copy :size="16" aria-hidden="true" /></button>
  </div>
</template>
