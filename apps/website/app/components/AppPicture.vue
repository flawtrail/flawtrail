<script setup lang="ts">
// A picture of the app, light or dark with the page. Only the one that is seen is loaded.
// Pressed, it is shown large (LargePicture.vue), and whole.
const { name, focus = "left top", plain, room } = defineProps<{ name: string; alt: string; /** What to keep in sight on a phone, where there is no room for all of a screen. */ focus?: string; /** Without the shadow, among others. */ plain?: boolean; /** How wide it gets on a large screen, if it doesn't have all of the page. */ room?: number }>();
const say = useSay();
const size = computed(() => sizeOf(name));
const wide = computed(() => room ?? (size.value.whole ? 1152 : Math.min(size.value.width, 1152)));
// On a phone a whole screen is cut to a square, so it is drawn wider than the phone.
const sizes = computed(() => (size.value.whole ? `(min-width: 72rem) ${wide.value}px, (min-width: 40rem) ${room ? 60 : 96}vw, 148vw` : `(min-width: ${wide.value + 48}px) ${wide.value}px, 92vw`));
</script>

<template>
  <figure :class="['overflow-hidden rounded-xl border border-line bg-panel', !plain && 'shadow-[0_24px_60px_-32px_rgb(40_30_110/0.35)] dark:shadow-none']">
    <button type="button" data-enlarge class="block w-full cursor-zoom-in -outline-offset-2" :aria-label="say(`Show it large: ${alt}`, `Vis det stort: ${alt}`)">
      <SizedImage
        v-for="{ src, dots, mode } in filesOf(name)"
        :key="src"
        :src="src"
        :dots="dots"
        :sizes="sizes"
        :alt="alt"
        :width="size.width"
        :height="size.height"
        :style="{ objectPosition: focus }"
        :class="[size.whole ? 'aspect-[1/1] w-full object-cover sm:aspect-[8/5]' : 'h-auto w-full', mode === 'light' ? 'dark:hidden' : mode && 'hidden dark:block']"
      />
    </button>
  </figure>
</template>
