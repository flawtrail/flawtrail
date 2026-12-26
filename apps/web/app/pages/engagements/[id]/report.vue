<script setup lang="ts">
// The report tab. The team writes the report here; system owners read the
// versions that were delivered to them.

definePageMeta({ fullBleed: true });

const { engagement } = useEngagement();
const full = computed(() => engagement.value.access.view === "full");
useHead(() => ({ title: `Report · ${engagement.value.code} ${engagement.value.title}` }));
</script>

<template>
  <ReportWorkspace v-if="full" />
  <ReportDelivered v-else />
</template>
