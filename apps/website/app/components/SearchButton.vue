<script setup lang="ts">
import { Search } from "@lucide/vue";

/** Looks like a field and opens the search. */
defineProps<{ placeholder?: string }>();
const say = useSay();
const open = useSearch();
const mod = ref("Ctrl");
onMounted(() => /Mac|iPhone|iPad/.test(navigator.platform) && (mod.value = "\u2318"));
/** The search comes when somebody is about to use it. */
const near = () => preloadComponents("CommandPalette");
</script>

<template>
  <button type="button" class="flex items-center gap-2.5 rounded-lg border border-line-strong bg-panel px-3 text-sm text-muted hover:border-accent hover:text-ink" aria-keyshortcuts="Control+K Meta+K" @click="open = true" @pointerenter="near" @focus="near">
    <Search :size="16" class="shrink-0" aria-hidden="true" />
    <span class="min-w-0 flex-1 truncate text-left">{{ placeholder ?? say("Search", "Søk") }}</span>
    <span class="flex gap-0.5 max-sm:hidden" aria-hidden="true"><kbd class="sk-kbd">{{ mod }}</kbd><kbd class="sk-kbd">K</kbd></span>
  </button>
</template>
