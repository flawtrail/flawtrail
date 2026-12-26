<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// A link a plugin gave: a page in Flawtrail, or another site in a new tab.
// `plain` keeps the colour of the text around it.
const props = defineProps<{ href: string; plain?: boolean }>();
const look = computed(() => ["hover:underline", !props.plain && "text-accent"]);
</script>

<template>
  <NuxtLink v-if="isInternal(href)" :to="href" :class="look"><slot /></NuxtLink>
  <a v-else :href="href" target="_blank" rel="noopener noreferrer" :title="href" :class="look"><slot /><Icon name="external-link" :size="12" class="-mt-0.5 ml-1 inline" /><span class="sr-only"> (opens in a new tab)</span></a>
</template>
