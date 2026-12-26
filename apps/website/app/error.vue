<script setup lang="ts">
const props = defineProps<{ error: { statusCode?: number } }>();
const missing = computed(() => props.error.statusCode === 404);
useHead({ title: () => (missing.value ? "Page not found" : "Something went wrong"), meta: [{ name: "robots", content: "noindex" }] });
</script>

<template>
  <NuxtLayout>
    <div class="site-wide flex flex-col items-start gap-5 py-24 lg:py-36">
      <h1 class="site-h2">{{ missing ? "There is no page here" : "Something went wrong" }}</h1>
      <p class="max-w-[60ch] text-body text-ink-2">{{ missing ? "The address may have changed, or it was never right." : "Load the page again. If that doesn't help, start from the front page." }}</p>
      <GoTo to="/" variant="primary">To the front page</GoTo>
    </div>
  </NuxtLayout>
</template>
