<script setup lang="ts">
// A picture in a guide. The layout hears the button and shows it large. How large it is comes from content.ts.
defineProps<{ src: string; alt?: string; width?: number | string; height?: number | string; dots?: number | string }>();
</script>

<template>
  <button type="button" data-enlarge class="site-enlarge" :aria-label="`Show it large: ${alt || 'picture'}`">
    <SizedImage v-if="dots" :src="src" :alt="alt ?? ''" :width="width!" :height="height!" :dots="+dots" :most="1600" :sizes="`(min-width: 72rem) ${Math.min(+width!, 760)}px, 94vw`" />
    <img v-else :src="src" :alt="alt" loading="lazy" decoding="async" />
  </button>
</template>
