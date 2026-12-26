<script setup lang="ts">
/** A plugin's own icon, as the app shows it. */
withDefaults(defineProps<{ id: string; size?: number }>(), { size: 44 });
</script>

<template>
  <img :src="`/plugins/${id}/icon.svg`" alt="" :width="size" :height="size" class="shrink-0 self-start" />
</template>
