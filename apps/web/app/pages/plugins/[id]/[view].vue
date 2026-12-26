<script setup lang="ts">
// A plugin's screen from the sidebar.
const route = useRoute();
const { views, load } = usePlugins();
await load();
const found = computed(() => views("sidebar").find((v) => v.plugin.id === route.params.id && v.view.id === route.params.view));
if (!found.value) throw createError({ statusCode: 404, statusMessage: "That screen doesn't exist, or its plugin is turned off." });
/** Whose screen it is, unless it is one of Flawtrail's own and says what it is for. */
const about = computed(() => {
  const { plugin, view } = found.value!;
  return [view.about, (plugin.repository || !view.about) && `From ${pluginOrigin(plugin)}.`].filter(Boolean).join(" ");
});
useHead(() => ({ title: found.value?.view.title ?? "Plugin" }));
</script>

<template>
  <div v-if="found" class="mx-auto flex h-full max-w-[1120px] flex-col px-4 pt-5 sm:px-6 sm:pt-6 xl:px-9 xl:pt-8">
    <!-- On a phone where it is from goes beside the title: the screen under it needs the room. -->
    <PageHeader class="max-sm:pb-3 max-sm:[&_p]:w-auto" :title="found.view.title" :description="about"><PluginTrust v-if="found.plugin.repository" trust="untrusted" /></PageHeader>
    <PluginView :plugin="found.plugin" :view="found.view" />
  </div>
</template>
