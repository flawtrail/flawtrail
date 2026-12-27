<script setup lang="ts">
// One of a plugin's own pages in Settings, for whoever manages plugins.
const route = useRoute();
const { data: plugin, error } = await useFetch<PluginDetail>(() => `/api/plugins/${route.params.id}`);
const view = computed(() => plugin.value?.screens.find((s) => s.id === route.params.view));
if (error.value || !view.value) throw createError({ statusCode: error.value?.statusCode ?? 404, statusMessage: error.value?.statusMessage ?? "That page doesn't exist." });
useHead(() => ({ title: view.value?.title }));
</script>

<template>
  <PluginPage v-if="plugin?.enabled && view" :plugin="plugin" :view="view" :place="{ settings: true }">
    <LinkButton :to="`/settings/plugins/${plugin.id}`" variant="ghost" size="sm" icon="chevron-left" class="mb-2 -ml-3">{{ plugin.name }}</LinkButton>
    <PageHeader class="max-sm:pb-3 max-sm:[&_p]:w-auto" :title="view.title" :description="view.about" />
  </PluginPage>
  <PageBody v-else-if="plugin" width="xl">
    <LinkButton :to="`/settings/plugins/${plugin.id}`" variant="ghost" size="sm" icon="chevron-left" class="mb-2 -ml-3">{{ plugin.name }}</LinkButton>
    <PageHeader :title="view?.title ?? ''" :description="`${plugin.name} is off. Turn it on to use this page.`" />
  </PageBody>
</template>
