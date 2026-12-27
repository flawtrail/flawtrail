<script setup lang="ts">
// A picture in the sizes that screens need. @nuxt/image makes them while the pages are made,
// so afterwards they are plain files: nothing here resizes pictures for whoever asks.
const { src, dots, sizes, most } = defineProps<{
  src: string;
  alt: string;
  /** How large it is when somebody has it shown large. On the page, the place it is in decides. */
  width: number | string;
  height: number | string;
  /** How many dots the file is wide. */
  dots: number;
  /** How wide it is on the page, as the attribute of the same name says it. */
  sizes: string;
  /** More dots than this are never seen. */
  most?: number;
  eager?: boolean;
}>();
const image = useImage();
const at = (width: number) => image(src, { format: "webp", quality: 84, width });
const widths = computed(() => widthsOf(Math.min(dots, most ?? dots)));
</script>

<template>
  <img :src="at(widths.at(-1)!)" :srcset="widths.map((w) => `${at(w)} ${w}w`).join(', ')" :sizes="sizes" :alt="alt" :width="width" :height="height" :loading="eager ? undefined : 'lazy'" decoding="async" :data-large="src" />
</template>
