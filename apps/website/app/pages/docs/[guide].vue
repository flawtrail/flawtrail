<script setup lang="ts">
import { SITE } from "#about";

const path = `/docs/${String(useRoute().params.guide)}`;
const all = guideGroups.flatMap((g) => g.links);
const at = all.findIndex((l) => l.to === path);
const { data: page } = await useAsyncData(path, () => queryCollection("guides").path(path).first());
if (at < 0 || !page.value) throw createError({ statusCode: 404, fatal: true });

const guide = all[at]!;
usePage({ title: guide.label, description: guide.says, name: guide.label, under: { name: "Docs", path: "/docs" } });
</script>

<template>
  <DocPage v-if="page" :title="guide.label" :others="guideGroups" listed="All guides" :sections="page.body.toc?.links">
    <LazyDocText hydrate-never :page="page" />
    <DocEnd :file="page.file" :before="all[at - 1]" :after="all[at + 1]" />
  </DocPage>
</template>
