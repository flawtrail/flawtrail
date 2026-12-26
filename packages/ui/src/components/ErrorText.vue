<script setup lang="ts">
import Icon from "./Icon.vue";

// Why something didn't work, beside where it was tried. Screen readers say it
// as soon as it shows up.
</script>

<template>
  <p class="flex items-start gap-2 text-sm text-danger" role="alert">
    <Icon name="circle-alert" :size="15" class="mt-0.5" /><span class="min-w-0 [overflow-wrap:anywhere]"><slot /></span>
  </p>
</template>
