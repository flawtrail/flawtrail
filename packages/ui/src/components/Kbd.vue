<script setup lang="ts">
import { computed } from "vue";
import { shortcutKeys, shortcutName } from "../utils";

const props = defineProps<{ shortcut: string }>();
const keys = computed(() => shortcutKeys(props.shortcut));
</script>

<template>
  <span class="relative inline-flex items-center gap-0.5">
    <span class="sr-only">{{ shortcutName(shortcut) }}</span>
    <kbd v-for="(k, i) in keys" :key="i" class="sk-kbd" aria-hidden="true">{{ k }}</kbd>
  </span>
</template>
