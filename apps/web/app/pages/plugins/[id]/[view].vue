<script setup lang="ts">
// A plugin's screen from the sidebar.
const route = useRoute();
const { views, load } = usePlugins();
const known = await load();
const found = computed(() => [...views("sidebar"), ...views("customer")].find((v) => v.plugin.id === route.params.id && v.view.id === route.params.view));
if (!found.value) throw pageError(known ? { statusCode: 404, statusMessage: "That screen doesn't exist, or its plugin is turned off." } : {});
/** Whose screen it is, unless it is one of Flawtrail's own and says what it is for. */
const about = computed(() => {
  const { plugin, view } = found.value!;
  return [view.about, (plugin.repository || !view.about) && `From ${pluginOrigin(plugin)}.`].filter(Boolean).join(" ");
});
useHead(() => ({ title: found.value?.view.title ?? "Plugin" }));
</script>

<template>
  <PluginPage v-if="found" :plugin="found.plugin" :view="found.view" :place="found.view.place === 'customer' && typeof route.query.customer === 'string' ? { customerId: route.query.customer } : undefined">
    <!-- On a phone where it is from goes beside the title: the screen under it needs the room. -->
    <PageHeader v-if="found.plugin.repository || !found.plugin.snapshots.length" class="max-sm:pb-3 max-sm:[&_p]:w-auto" :title="found.view.title" :description="about"><PluginTrust v-if="found.plugin.repository" trust="untrusted" /></PageHeader>
  </PluginPage>
</template>
