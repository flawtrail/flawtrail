<script setup lang="ts">
import { addressParts } from "@flawtrail/core";

// An address, a host or a path that may be long. It goes on in the next line after
// a / or a dot, not in the middle of a word, and is copied as it is.
const props = defineProps<{ text: string }>();
const parts = computed(() => addressParts(props.text));
</script>

<template>
  <span class="[overflow-wrap:anywhere]"><template v-for="(part, i) in parts" :key="i"><wbr v-if="i" />{{ part }}</template></span>
</template>
