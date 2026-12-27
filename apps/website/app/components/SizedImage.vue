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
const sizesOf = usePictureSizes();
const files = computed(() => sizesOf(src, Math.min(dots, most ?? dots)));
</script>

<template>
  <img :src="files.at(-1)!.to" :srcset="files.map((f) => `${f.to} ${f.width}w`).join(', ')" :sizes="sizes" :alt="alt" :width="width" :height="height" :loading="eager ? undefined : 'lazy'" decoding="async" :data-large="src" />
</template>
