<script setup lang="ts">
import { useResizeObserver } from "@vueuse/core";

// A plugin's screen as a page of its own: in the same column as other pages, and scrolled
// at the edge of the window like them. The frame is as wide as the window for that, so it
// has to hear how wide the column is.
defineProps<{ plugin: { id: string; name: string; repository: string; whiteboards?: boolean }; view: { id: string; title: string }; place?: PluginPlace }>();
const slots = defineSlots<{ default?(): unknown; after?(): unknown }>();

const column = ref<HTMLElement | null>(null);
const page = shallowRef<PluginFrame>();
useResizeObserver(column, () => {
  const { paddingLeft, maxWidth } = getComputedStyle(column.value!);
  const now = { gutter: parseFloat(paddingLeft), width: parseFloat(maxWidth), top: slots.default ? 0 : 20 };
  if (now.gutter !== page.value?.gutter || now.width !== page.value.width) page.value = now;
});
</script>

<template>
  <div class="flex h-full flex-col">
    <!-- With the same room for a scrollbar as the frame, so that both columns are in line. -->
    <div class="shrink-0 overflow-hidden [scrollbar-gutter:stable]">
      <div ref="column" :class="[PAGE_COLUMN, PAGE_WIDTH.xl, $slots.default && (!plugin.whiteboards || place) && 'pt-5 sm:pt-6 xl:pt-8']"><slot /></div>
    </div>
    <div v-if="plugin.whiteboards" class="min-h-0 flex-1 overflow-auto [scrollbar-gutter:stable]">
      <div :class="[PAGE_COLUMN, PAGE_WIDTH.xl]"><LazyWhiteboardGallery :engagement-id="place?.engagementId" /></div>
    </div>
    <PluginView v-else :plugin="plugin" :view="view" :place="place" :page="page" />
    <div v-if="$slots.after" class="shrink-0"><div :class="[PAGE_COLUMN, PAGE_WIDTH.xl]"><slot name="after" /></div></div>
  </div>
</template>
