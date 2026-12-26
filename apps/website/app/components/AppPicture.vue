<script setup lang="ts">
// A picture of the app, light or dark with the page. Only the one that is seen is loaded.
// Pressed, it is shown large (LargePicture.vue), and whole.
withDefaults(defineProps<{ name: string; alt: string; /** What to keep in sight on a phone, where there is no room for all of it. */ focus?: string }>(), { focus: "left top" });
</script>

<template>
  <figure class="overflow-hidden rounded-xl border border-line bg-panel shadow-[0_24px_60px_-32px_rgb(40_30_110/0.35)] dark:shadow-none">
    <button type="button" data-enlarge class="block w-full cursor-zoom-in -outline-offset-2" :aria-label="`Show it large: ${alt}`">
      <img
        v-for="mode in ['light', 'dark']"
        :key="mode"
        :src="`/pictures/${name}-${mode}.webp`"
        :alt="alt"
        width="1680"
        height="1050"
        loading="lazy"
        decoding="async"
        :style="{ objectPosition: focus }"
        :class="['aspect-[1/1] w-full object-cover sm:aspect-[8/5]', mode === 'light' ? 'dark:hidden' : 'hidden dark:block']"
      />
    </button>
  </figure>
</template>
