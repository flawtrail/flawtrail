<script setup lang="ts">
import { X } from "@lucide/vue";

// Shows a picture on the page in full. Whatever has data-enlarge can be pressed, also in
// texts that are finished HTML: the layout hears it and calls open().
const say = useSay();
const box = useTemplateRef("box");
const picture = shallowRef<{ src: string; alt: string; width: number; height: number }>();

async function open(e: MouseEvent) {
  const pressed = (e.target as Element).closest("[data-enlarge]");
  // There may be one for light and one for dark.
  const img = [...(pressed?.querySelectorAll("img") ?? [])].find((i) => i.offsetWidth);
  if (!img) return;
  picture.value = { src: img.currentSrc || img.src, alt: img.alt, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
  await nextTick();
  box.value?.showModal();
}
defineExpose({ open });
</script>

<template>
  <dialog ref="box" class="site-large" :aria-label="picture?.alt || say('Picture', 'Bilde')" @click="box?.close()" @close="picture = undefined">
    <template v-if="picture">
      <div class="site-large-room sk-scroll"><img v-bind="picture" /></div>
      <p v-if="picture.alt" class="site-large-words">{{ picture.alt }}</p>
      <button type="button" class="site-large-close" :aria-label="say('Close', 'Lukk')"><X :size="20" aria-hidden="true" /></button>
    </template>
  </dialog>
</template>
