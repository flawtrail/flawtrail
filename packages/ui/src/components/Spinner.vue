<script setup lang="ts">
import { $t } from "@flawtrail/i18n/say";

withDefaults(defineProps<{ size?: number }>(), { size: 14 });
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 16 16" class="animate-spin text-current" role="status" :aria-label="$t('ui.loading')">
    <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.75" />
    <path d="M14.25 8A6.25 6.25 0 0 0 8 1.75" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
  </svg>
</template>
