<script setup lang="ts">
// The shared inbox, the newest first.
const props = defineProps<{ data: WidgetOf<"inbox"> }>();
const items = computed(() => props.data.items.map((i) => ({ ...i, icon: REPORTER_ICONS[i.source], from: i.reporter?.name ?? "", place: i.system?.name, to: `/inbox?item=${i.id}` })));
</script>

<template>
  <HomeCard title="Shared inbox" :about="data.total ? `${plural(data.total, 'report')} without an engagement.` : undefined" to="/inbox">
    <HomeReported :items="items" :more="data.total - items.length" empty="Nothing is waiting. What people and agents report without an engagement shows up here." />
  </HomeCard>
</template>
