<script setup lang="ts">
import { computed } from "vue";
import { shortcutKeys } from "../utils";

const props = defineProps<{ shortcut: string }>();
const keys = computed(() => shortcutKeys(props.shortcut));
</script>

<template>
  <span class="inline-flex items-center gap-0.5" :aria-label="shortcut">
    <kbd v-for="(k, i) in keys" :key="i" class="sk-kbd">{{ k }}</kbd>
  </span>
</template>
