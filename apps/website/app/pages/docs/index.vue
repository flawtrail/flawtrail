<script setup lang="ts">
import { SITE } from "#about";

usePage({
  title: "Docs: install, use and extend",
  description: `The guides to ${SITE.name}: first steps, Docker and Kubernetes, backups, AI agents, imports, report themes and writing plugins.`,
  name: "Docs",
});
</script>

<template>
  <div>
    <section class="site-wide pb-12 pt-12 lg:pb-16 lg:pt-20">
      <h1 class="site-h1">Docs</h1>
      <p class="mt-6 max-w-[56ch] text-lead text-ink-2">New here? Begin with the <NuxtLink to="/docs/first-steps" class="site-link">first steps</NuxtLink>. They take you from an empty installation to a report somebody can act on.</p>
      <SearchButton class="mt-8 min-h-12 w-full max-w-xl !text-body" placeholder="Search the guides and plugins" />
    </section>

    <section v-for="g in guideGroups" :key="g.title" class="site-wide">
      <div class="grid gap-x-14 gap-y-4 border-t border-line py-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,9fr)]">
        <h2 class="site-h2 !text-2xl">{{ g.title }}</h2>
        <LazyGuideList hydrate-never :guides="g.links" />
      </div>
    </section>

    <section class="site-wide pb-24 pt-6 lg:pb-32">
      <p class="max-w-[62ch] text-body text-ink-2">Every official plugin has <NuxtLink to="/plugins" class="site-link">a page of its own</NuxtLink>. The REST API is described inside the app, under Settings, for the version you run.</p>
    </section>
  </div>
</template>
