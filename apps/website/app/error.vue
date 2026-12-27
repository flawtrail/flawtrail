<script setup lang="ts">
import missingTexts from "#locales";

const props = defineProps<{ error: { statusCode?: number } }>();
const { language, at } = useLanguage();
usePageLanguage(language.value.code);
bringTexts(language.value.code, (await missingTexts[language.value.code]!()).default);
const t = useTexts("frame");
const missing = computed(() => props.error.statusCode === 404);
useHead({
  title: () => t(missing.value ? "error.missing" : "error.title"),
  meta: [{ name: "robots", content: "noindex" }],
});
</script>

<template>
  <NuxtLayout>
    <LazyMissingPage v-if="missing" />
    <div v-else class="site-wide flex flex-col items-start gap-5 py-24 lg:py-36">
      <h1 class="site-h2">{{ t("error.title") }}</h1>
      <p class="max-w-[60ch] text-body text-ink-2">{{ t("error.text") }}</p>
      <GoTo :to="at('/')" variant="primary">{{ t("error.home") }}</GoTo>
    </div>
  </NuxtLayout>
</template>
