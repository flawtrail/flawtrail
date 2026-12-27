<script setup lang="ts">
// A picture of the app, light or dark with the page. Only the one that is seen is loaded.
// Pressed, it is shown large (LargePicture.vue), and whole.
const { name, focus = "left top", plain } = defineProps<{ name: string; alt: string; /** What to keep in sight on a phone, where there is no room for all of a screen. */ focus?: string; /** Without the shadow, among others. */ plain?: boolean }>();
const say = useSay();
const size = computed(() => sizeOf(name));
</script>

<template>
  <figure :class="['overflow-hidden rounded-xl border border-line bg-panel', !plain && 'shadow-[0_24px_60px_-32px_rgb(40_30_110/0.35)] dark:shadow-none']">
    <button type="button" data-enlarge class="block w-full cursor-zoom-in -outline-offset-2" :aria-label="say(`Show it large: ${alt}`, `Vis det stort: ${alt}`)">
      <img
        v-for="mode in ['light', 'dark']"
        :key="mode"
        :src="`/pictures/${name}-${mode}.webp`"
        :alt="alt"
        :width="size.width"
        :height="size.height"
        loading="lazy"
        decoding="async"
        :style="{ objectPosition: focus }"
        :class="[size.whole ? 'aspect-[1/1] w-full object-cover sm:aspect-[8/5]' : 'h-auto w-full', mode === 'light' ? 'dark:hidden' : 'hidden dark:block']"
      />
    </button>
  </figure>
</template>
