<script setup lang="ts">
// What agents and scanners found, before a person has said that it is real.
const props = defineProps<{ data: WidgetOf<"agents"> }>();
const ICONS: Record<string, string> = { agent: "bot", import: "scan-search", plugin: "blocks" };
const total = computed(() => Object.values(props.data.bySeverity).reduce((a, b) => a + b, 0));
const items = computed(() =>
  props.data.items.map(({ engagement, source, ...i }) => ({
    ...i,
    icon: ICONS[source]!,
    place: engagement ? `Triage in ${engagement.code}` : "Shared inbox",
    to: engagement ? `/engagements/${engagement.id}/findings/${i.id}` : `/inbox?item=${i.id}`,
  })),
);
</script>

<template>
  <HomeCard title="Reported by agents" :about="total ? `${plural(total, 'finding')} ${total === 1 ? 'waits' : 'wait'} for a person: ${severityParts(data.bySeverity)}.` : undefined">
    <HomeReported :items="items" :more="total - items.length" empty="Nothing is waiting. What an AI agent or a scan hands in shows up here until somebody has looked at it." />
  </HomeCard>
</template>
