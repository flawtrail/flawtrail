<script setup lang="ts">
import { trustInfo } from "@flawtrail/plugin-kit/trust";
import { Badge } from "@flawtrail/ui";

// How far one exact version of a plugin is trusted.
const props = defineProps<{ trust: string }>();
const level = computed(() => trustInfo(props.trust));
const TONE: Record<string, "success" | "info" | "warning" | "danger" | "muted"> = { official: "success", reviewed: "info", unreviewed: "warning", untrusted: "danger" };
</script>

<template>
  <Badge :tone="TONE[trust] ?? 'muted'" :title="level.description">{{ level.label }}</Badge>
</template>
