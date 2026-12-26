<script setup lang="ts">
// A plugin's tab in an engagement.
const route = useRoute();
const { engagement } = useEngagement();
const { views, load } = usePlugins();
await load();
const found = computed(() => (engagement.value.pluginsExcluded ? undefined : views("engagement", engagement.value.access.view === "full").find((v) => v.plugin.id === route.params.plugin && v.view.id === route.params.view)));
if (!found.value) throw createError({ statusCode: 404, statusMessage: "That screen doesn't exist, or its plugin is turned off." });
useHead(() => ({ title: `${found.value?.view.title ?? "Plugin"} · ${engagement.value.code} ${engagement.value.title}` }));
</script>

<template>
  <div v-if="found" class="mx-auto flex h-full max-w-[1120px] flex-col px-4 pt-5 sm:px-6 xl:px-9">
    <PluginView :plugin="found.plugin" :view="found.view" :place="{ engagementId: engagement.id }" />
    <p class="shrink-0 py-2 text-xs" :class="found.plugin.repository ? 'text-danger' : 'text-faint'">From {{ pluginOrigin(found.plugin) }}.</p>
  </div>
</template>
