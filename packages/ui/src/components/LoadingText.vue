<script setup lang="ts">
import Spinner from "./Spinner.vue";

// One line in the place of what is on its way: "Reading the plugin…".
</script>

<template>
  <p class="flex items-center gap-2 text-sm text-muted" role="status"><Spinner :size="14" /><slot /></p>
</template>
