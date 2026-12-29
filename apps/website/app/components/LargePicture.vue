<script setup lang="ts">
import { X } from "@lucide/vue";

// Shows a picture on the page in full. Whatever has data-enlarge can be pressed, also in
// texts that are finished HTML: the layout hears it and calls open().
const t = useTexts("frame");
const box = useTemplateRef("box");
const picture = shallowRef<{ src: string; alt: string; width: number; height: number; tall: boolean }>();

async function open(e: MouseEvent) {
  const pressed = (e.target as Element).closest("[data-enlarge]");
  // There may be one for light and one for dark.
  const img = [...(pressed?.querySelectorAll("img") ?? [])].find((i) => i.offsetWidth);
  if (!img) return;
  // The page has it as small as it is there (SizedImage.vue). This is the whole file, no larger than its attributes say.
  const [width, height] = [img.getAttribute("width"), img.getAttribute("height")].map(Number) as [number, number];
  // One that is so tall that it would be smaller than on the page, if all of it had to fit, is scrolled instead.
  const tall = (innerHeight * width) / height < img.offsetWidth * 1.2;
  picture.value = { src: img.dataset.large ?? img.src, alt: img.alt, width, height, tall };
  await nextTick();
  box.value?.showModal();
}
defineExpose({ open });
</script>

<template>
  <dialog ref="box" class="site-large" :aria-label="t('picture.name')" @click="box?.close()" @close="picture = undefined">
    <template v-if="picture">
      <div class="site-large-room sk-scroll" :tabindex="picture.tall ? 0 : undefined" :style="{ maxWidth: `min(100%, ${picture.width}px)` }"><img :src="picture.src" :alt="picture.alt" :width="picture.width" :height="picture.height" :style="picture.tall && { maxHeight: 'none' }" /></div>
      <p v-if="picture.alt" class="site-large-words" aria-hidden="true">{{ picture.alt }}</p>
      <button type="button" class="site-large-close" autofocus :aria-label="t('picture.close')"><X :size="20" aria-hidden="true" /></button>
    </template>
  </dialog>
</template>
