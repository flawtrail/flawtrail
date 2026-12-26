<script setup lang="ts">
import { SITE } from "#about";

/** `file`: where the text is written. */
defineProps<{ file: string; before?: { label: string; to: string }; after?: { label: string; to: string } }>();
</script>

<template>
  <footer class="mt-14 border-t border-line pt-6">
    <div class="flex flex-wrap justify-between gap-4 text-body">
      <NuxtLink v-if="before" :to="before.to" rel="prev" class="group"><span class="block text-sm text-muted">Before this</span><span class="font-semibold text-ink group-hover:text-accent">{{ before.label }}</span></NuxtLink>
      <NuxtLink v-if="after" :to="after.to" rel="next" class="group ml-auto text-right"><span class="block text-sm text-muted">After this</span><span class="font-semibold text-ink group-hover:text-accent">{{ after.label }}</span></NuxtLink>
    </div>
    <p class="mt-8 text-sm text-muted">Something wrong or missing? <a :href="`${SITE.repository}/edit/main/${file}`" class="site-link">Change this page</a>.</p>
  </footer>
</template>
