<script setup lang="ts">
// What agents and scanners found, before a person has said that it is real.
const props = defineProps<{ data: WidgetOf<"agents"> }>();
const ICONS: Record<string, string> = { agent: "bot", import: "scan-search", plugin: "blocks" };
const total = computed(() => Object.values(props.data.bySeverity).reduce((a, b) => a + b, 0));
const items = computed(() =>
  props.data.items.map(({ engagement, source, ...i }) => ({
    ...i,
    icon: ICONS[source]!,
    place: engagement ? $t("home.agents.triageIn", { engagement: engagement.code }) : $t("home.widgets.inbox.label"),
    to: engagement ? `/engagements/${engagement.id}/findings/${i.id}` : `/inbox?item=${i.id}`,
  })),
);
</script>

<template>
  <HomeCard :title="$t('home.widgets.agents.label')" :about="total ? $t('home.agents.waiting', { count: total, severities: severityParts(data.bySeverity) }) : undefined">
    <HomeReported :items="items" :more="total - items.length" :empty="$t('home.agents.empty')" />
  </HomeCard>
</template>
