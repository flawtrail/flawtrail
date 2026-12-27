<script setup lang="ts">
const props = defineProps<{ error: { statusCode?: number } }>();
const say = useSay();
usePageLanguage(isNorwegian(useRoute().path));
const missing = computed(() => props.error.statusCode === 404);
useHead({
  title: () => (missing.value ? say("Page not found", "Fant ikke siden") : say("Something went wrong", "Noe gikk galt")),
  meta: [{ name: "robots", content: "noindex" }],
});
</script>

<template>
  <NuxtLayout>
    <LazyMissingPage v-if="missing" />
    <div v-else class="site-wide flex flex-col items-start gap-5 py-24 lg:py-36">
      <h1 class="site-h2">{{ say("Something went wrong", "Noe gikk galt") }}</h1>
      <p class="max-w-[60ch] text-body text-ink-2">{{ say("Load the page again. If that doesn't help, start from the front page.", "Last siden på nytt. Hjelper ikke det, så start fra forsiden.") }}</p>
      <GoTo :to="say('/', '/no')" variant="primary">{{ say("To the front page", "Til forsiden") }}</GoTo>
    </div>
  </NuxtLayout>
</template>
