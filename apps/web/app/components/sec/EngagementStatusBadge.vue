<script setup lang="ts">
import { StatusMark } from "@flawtrail/ui";

const props = defineProps<{ status: string; size?: "xs" | "sm" }>();
const meta = computed(() => engagementStatusMeta(props.status));
</script>

<template>
  <StatusMark :tone="meta.tone" :label="meta.label" :size="size ?? 'sm'" :title="meta.description" />
</template>
