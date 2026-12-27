<script setup lang="ts">
/** Code out of a guide, as the guide has it, so that it is written in one place only. */
const { guide, language } = defineProps<{ guide: string; language: string }>();

type Node = string | [string, Record<string, unknown>, ...unknown[]];
const { data } = await useAsyncData(`code:${guide}:${language}`, () => queryCollection("guides").path(guide).select("body").first(), {
  // The colours of the words come last, as a style of their own.
  transform: (page) => ({ body: { type: "minimark" as const, value: ((page?.body.value ?? []) as Node[]).filter((n) => typeof n !== "string" && (n[0] === "style" || (n[0] === "pre" && n[1].language === language))) } }),
});
if (!data.value?.body.value.some((n) => n[0] === "pre")) throw createError({ statusCode: 500, statusMessage: `${guide} has no ${language} in it.` });
</script>

<template>
  <CodeCopier class="site-text max-w-none [&_.site-code]:my-0"><ContentRenderer v-if="data" :value="data" /></CodeCopier>
</template>
