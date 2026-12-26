<script setup lang="ts">
// A picture in a guide. The layout hears the button and shows it large.
defineProps<{ src: string; alt?: string; width?: number | string; height?: number | string }>();
</script>

<template>
  <button type="button" data-enlarge class="site-enlarge" :aria-label="`Show it large: ${alt || 'picture'}`"><img :src="src" :alt="alt" :width="width" :height="height" loading="lazy" decoding="async" /></button>
</template>
