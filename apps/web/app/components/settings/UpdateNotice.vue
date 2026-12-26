<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// A newer version is out. Only administrators see it, and only in Settings:
// nobody else can do anything about it.
const { data } = useUpdate();
const newer = computed(() => data.value?.newer ?? null);
</script>

<template>
  <a
    v-if="newer"
    :href="newer.url"
    target="_blank"
    rel="noopener noreferrer"
    class="flex items-start gap-2 rounded-md border border-line-strong bg-raised px-2.5 py-2 text-xs text-ink-2 hover:bg-hover"
  >
    <Icon name="circle-arrow-up" :size="15" class="mt-px shrink-0 text-accent" />
    <span class="min-w-0">
      <span class="block font-semibold text-ink">Version {{ newer.version }} is out</span>
      <span class="block">{{ newer.security ? "It fixes security problems." : newer.trial ? "It is there to be tried out." : `You run ${data!.version}.` }} <span class="underline underline-offset-2">See what's new</span></span>
    </span>
  </a>
</template>
