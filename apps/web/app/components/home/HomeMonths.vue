<script setup lang="ts">
// Findings released per month, by severity: the chart of Insights for a year.
const props = defineProps<{ data: WidgetOf<"months"> }>();
const informational = computed(() => props.data.some((m) => m.info));
</script>

<template>
  <section class="sk-card p-5" :aria-label="$t('home.widgets.months.label')">
    <StackedColumns :title="$t('home.widgets.months.label')" :data="foundColumns(data, 'month')" :series="sevSeries()" :height="200" />
    <p v-if="informational" class="mt-2 text-xs text-muted">{{ $t("home.months.informational") }}</p>
  </section>
</template>
