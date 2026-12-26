<script setup lang="ts">
withDefaults(defineProps<{ width?: keyof typeof PAGE_WIDTH }>(), { width: "lg" });
</script>

<template>
  <!-- Room for the scrollbar also when there is none, so that nothing moves sideways from page to page. -->
  <div class="sk-scroll sk-app-page h-full overflow-y-auto [scrollbar-gutter:stable]">
    <div :class="['@container/page pb-12 pt-5 sm:pt-6 xl:pt-8', PAGE_COLUMN, PAGE_WIDTH[width]]">
      <slot />
    </div>
  </div>
</template>
