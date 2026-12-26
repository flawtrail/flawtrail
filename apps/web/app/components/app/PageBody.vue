<script setup lang="ts">
withDefaults(defineProps<{ width?: "md" | "lg" | "xl" }>(), { width: "lg" });
</script>

<template>
  <div class="sk-scroll sk-app-page h-full overflow-y-auto">
    <div :class="['@container/page mx-auto px-4 pb-12 pt-5 sm:px-6 sm:pt-6 xl:px-9 xl:pt-8', width === 'md' ? 'max-w-3xl' : width === 'xl' ? 'max-w-[1440px]' : 'max-w-[1120px]']">
      <slot />
    </div>
  </div>
</template>
