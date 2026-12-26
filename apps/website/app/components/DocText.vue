<script setup lang="ts">
import type { GuidesCollectionItem, PluginsCollectionItem } from "@nuxt/content";

// The text of a guide. It is finished HTML, so pages show it with hydrate-never and the
// browser gets no code for it. What can be pressed in it is heard by the page around it.
defineProps<{ page: GuidesCollectionItem | PluginsCollectionItem }>();
</script>

<template>
  <ContentRenderer :value="page" class="site-text" />
</template>
