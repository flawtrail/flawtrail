<script setup lang="ts">
import { StatusMark } from "@flawtrail/ui";

// QA state of a finding (the team's view only).
const props = defineProps<{ state: string | null; size?: "xs" | "sm" }>();
const meta = computed(() => (props.state ? stateMeta(props.state) : null));
</script>

<template>
  <StatusMark v-if="meta" :tone="meta.tone" :label="meta.label" :size="size ?? 'sm'" :title="meta.description" />
</template>
