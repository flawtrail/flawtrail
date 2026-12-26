<script setup lang="ts">
// The systems with the most open findings.
const props = defineProps<{ data: WidgetOf<"worst"> }>();
const items = computed(() =>
  props.data.map(({ system, open, counts }) => ({
    name: system?.name ?? "No system",
    code: system?.key || undefined,
    count: open,
    to: system ? `/systems/${system.id}` : "/findings?status=open",
    detail: `${plural(open, "open finding")}: ${severityParts(counts)}`,
  })),
);
</script>

<template>
  <HomeCard title="Systems with the most open findings" to="/systems">
    <BarList :items="items" name-width="14rem" empty="No open findings on any system." class="px-5 pb-5" />
  </HomeCard>
</template>
