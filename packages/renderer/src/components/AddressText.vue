<script setup lang="ts">
import { addressParts } from "@flawtrail/core";

// An address in a narrow column: it goes on in the next line after a / or a dot.
defineProps<{ text: string }>();
</script>

<template>
  <template v-for="(part, i) in addressParts(text)" :key="i"><wbr v-if="i" />{{ part }}</template>
</template>
