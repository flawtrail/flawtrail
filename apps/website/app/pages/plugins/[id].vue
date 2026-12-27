<script setup lang="ts">
import { SITE } from "#about";

const path = `/plugins/${String(useRoute().params.id)}`;
const [groups, { data: page }] = await Promise.all([usePlugins(), useAsyncData(path, () => queryCollection("plugins").path(path).first())]);
if (!page.value) throw createError({ statusCode: 404, fatal: true });

const { name, says } = page.value;
usePage({ title: `${name} plugin`, description: says, name: name, under: { name: "Plugins", path: "/plugins" }, plugin: String(useRoute().params.id) });

/** "{site}" is the address somebody writes in the settings. */
const reaches = computed(() => page.value!.hosts.map((h) => (h.startsWith("{") ? "the address you give it" : h)));
</script>

<template>
  <DocPage v-if="page" :title="`${name} plugin`" :others="groups" listed="All plugins" :sections="page.body.toc?.links">
    <template #tools><GoTo :to="page.source" size="sm"><BrandLogo name="simple-icons:github" size="15" aria-hidden="true" />Source code</GoTo></template>
    <LazyDocText hydrate-never :page="page" />
    <section class="mt-12 rounded-xl border border-line bg-panel px-5 py-5 [overflow-wrap:anywhere] sm:px-6" aria-labelledby="asks">
      <h2 id="asks" class="site-h3">What it asks for when you install it</h2>
      <ul v-if="page.asks.length" class="mt-2 list-disc pl-5 text-body text-ink-2 marker:text-line-strong"><li v-for="a in page.asks" :key="a">{{ a }}</li></ul>
      <p v-else class="mt-2 text-body text-ink-2">Nothing. It can't read any of your data.</p>
      <p class="mt-3 text-body text-ink-2">{{ reaches.length ? `It may reach ${reaches.join(", ")}, and nothing else outside.` : "It can't reach anything outside." }}</p>
      <p class="mt-3 text-sm text-muted">Version {{ page.version }} comes with {{ SITE.name }}. Install it under Settings, Plugins, where newer versions show up too. Its code is open, under the MIT licence: <a :href="page.source" class="site-link">read it on GitHub</a>.</p>
    </section>
    <DocEnd :file="page.file" />
  </DocPage>
</template>
