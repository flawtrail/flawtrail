<script setup lang="ts">
// The systems with the most open findings.
const props = defineProps<{ data: WidgetOf<"worst"> }>();
const items = computed(() =>
  props.data.map(({ system, open, counts }) => ({
    name: system?.name ?? $t("home.worst.noSystem"),
    code: system?.key || undefined,
    count: open,
    to: system ? `/systems/${system.id}` : "/findings?status=open",
    detail: $t("home.worst.open", { count: open, severities: severityParts(counts) }),
  })),
);
</script>

<template>
  <HomeCard :title="$t('home.widgets.worst.label')" to="/systems">
    <BarList :items="items" name-width="14rem" :empty="$t('home.worst.empty')" class="px-5 pb-5" />
  </HomeCard>
</template>
