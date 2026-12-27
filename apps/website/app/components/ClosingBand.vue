<script setup lang="ts">
defineProps<{ title: string; text: string }>();
</script>

<template>
  <section class="site-wide pb-20 lg:pb-28">
    <div class="band relative isolate overflow-hidden rounded-2xl ring-1 ring-inset ring-line">
      <FjordLandscape class="view" :tint="false" />
      <div class="flex max-w-lg flex-col items-start gap-4 px-6 pb-36 pt-10 sm:px-10 md:py-14">
        <h2 class="site-h2">{{ title }}</h2>
        <p class="max-w-[42ch] text-body md:max-lg:max-w-[32ch] text-ink-2">{{ text }}</p>
        <div class="mt-2 flex flex-wrap gap-3"><slot /></div>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* The shore from the app's home page. */
.band { background: #eeedff; }
.dark .band { background: #272744; }
.view {
  position: absolute;
  z-index: -1;
  right: 0;
  bottom: 0;
  width: 66%;
  height: 100%;
  mask-image: linear-gradient(to right, transparent, black 46%);
}
/* So that the words don't end up on the mountains. */
@media (width < 64rem) {
  .view { width: 54%; }
}
@media (width < 48rem) {
  .view { width: 100%; height: 9rem; mask-image: linear-gradient(transparent, black 42%); }
}
</style>
