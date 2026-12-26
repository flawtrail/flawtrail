<script setup lang="ts">
import type { RenderContext } from "../context";
import { severityLabel } from "./report";

// A severity as the theme sets it: tinted, solid or coloured text
// (tokens.severity.style, switched by data-severity-style on .sk-doc).
defineProps<{ severity: string; ctx: RenderContext }>();
</script>

<template>
  <span class="sk-sev" :data-sev="severity">{{ severityLabel(ctx, severity) }}</span>
</template>
