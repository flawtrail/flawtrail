<script setup lang="ts">
// `reads`: whoever sees it can only read it. With nothing in it to press, Tab leads to the page
// itself, so that the keys can still scroll it.
withDefaults(defineProps<{ width?: keyof typeof PAGE_WIDTH; reads?: boolean }>(), { width: "lg" });
</script>

<template>
  <!-- Room for the scrollbar also when there is none, so that nothing moves sideways from page to page. -->
  <!-- It takes the focus, so that the keys scroll it, after a page change and from the link past the menus. -->
  <div :tabindex="reads ? 0 : -1" :class="['sk-scroll sk-app-page h-full overflow-y-auto [scrollbar-gutter:stable]', reads ? '-outline-offset-2' : 'outline-none']">
    <div :class="['@container/page pb-12 pt-5 sm:pt-6 xl:pt-8', PAGE_COLUMN, PAGE_WIDTH[width]]">
      <slot />
    </div>
  </div>
</template>
