<script setup lang="ts">
// A plugin's tab in an engagement.
const route = useRoute();
const { engagement } = useEngagement();
const { views, load } = usePlugins();
const known = await load();
const found = computed(() => (engagement.value.pluginsExcluded ? undefined : views("engagement", engagement.value.access.view === "full").find((v) => v.plugin.id === route.params.plugin && v.view.id === route.params.view)));
if (!found.value) throw pageError(known ? { statusCode: 404, statusMessage: "This page doesn't exist, or its plugin is turned off." } : {});
useHead(() => ({ title: `${found.value?.view.title ?? "Plugin"} · ${engagement.value.code} ${engagement.value.title}` }));
</script>

<template>
  <PluginPage v-if="found" :plugin="found.plugin" :view="found.view" :place="{ engagementId: engagement.id }">
    <template #after><p class="py-2 text-xs" :class="found.plugin.repository ? 'text-danger' : 'text-faint'">From {{ pluginOrigin(found.plugin) }}.</p></template>
  </PluginPage>
</template>
