<script setup lang="ts">
// Findings released per month, by severity: the chart of Insights for a year.
const props = defineProps<{ data: WidgetOf<"months"> }>();
const informational = computed(() => props.data.some((m) => m.info));
</script>

<template>
  <section class="sk-card p-5" aria-label="Findings per month">
    <StackedColumns title="Findings per month" :data="foundColumns(data, 'month')" :series="SEV_SERIES" :height="200" />
    <p v-if="informational" class="mt-2 text-xs text-muted">Informational findings are in the table view but not drawn.</p>
  </section>
</template>
