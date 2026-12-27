<script setup lang="ts">
// The shared inbox, the newest first.
const props = defineProps<{ data: WidgetOf<"inbox"> }>();
const items = computed(() => props.data.items.map((i) => ({ ...i, icon: REPORTER_ICONS[i.source], from: i.reporter?.name ?? "", place: i.system?.name, to: `/inbox?item=${i.id}` })));
</script>

<template>
  <HomeCard :title="$t('home.widgets.inbox.label')" :about="data.total ? $t('home.inbox.waiting', { count: data.total }) : undefined" to="/inbox">
    <HomeReported :items="items" :more="data.total - items.length" :empty="$t('home.inbox.empty')" />
  </HomeCard>
</template>
