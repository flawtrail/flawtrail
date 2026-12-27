<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

/** Over the title of a page that is about one thing: the way back to the list of them. */
defineProps<{ to: string; label: string }>();
</script>

<template>
  <NuxtLink :to="to" class="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><Icon name="chevron-left" :size="15" />{{ label }}</NuxtLink>
</template>
