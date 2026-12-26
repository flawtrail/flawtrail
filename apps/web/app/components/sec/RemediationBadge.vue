<script setup lang="ts">
import { Badge } from "@flawtrail/ui";

// Remediation status of a released finding.
const props = defineProps<{ status: string | null }>();
const meta = computed(() => (props.status ? remediationMeta(props.status) : null));
</script>

<template>
  <Badge v-if="meta" :tone="meta.tone" :title="meta.description">{{ meta.label }}</Badge>
</template>
