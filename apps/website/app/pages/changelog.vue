<script setup lang="ts">
import { SITE } from "#about";

const { data: page } = await useAsyncData("/changelog", () => queryCollection("guides").path("/changelog").first());
if (!page.value) throw createError({ statusCode: 404, fatal: true });
usePage({ title: "Changelog", description: `What is new in each version of ${SITE.name}, and what an update needs from you.`, name: "Changelog" });
</script>

<template>
  <DocPage v-if="page" title="Changelog" :others="guideGroups" listed="All guides" :sections="page.body.toc?.links">
    <LazyDocText hydrate-never :page="page" />
    <DocEnd :file="page.file" />
  </DocPage>
</template>
