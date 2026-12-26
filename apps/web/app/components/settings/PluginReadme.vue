<script setup lang="ts">
import { markdownToDoc } from "@flawtrail/core";
import { Dialog } from "@flawtrail/ui";

// What a plugin's author wrote about it, with the pictures from its file.
const props = defineProps<{ readme: string; images: Record<string, string> }>();
/** Its first line is the plugin's name, which the page says already. */
const doc = computed(() => markdownToDoc(props.readme.replace(/^\s*#\s.*(\n|$)/, ""), { full: true }));
const large = ref<{ src: string; alt: string } | null>(null);
</script>

<template>
  <div class="min-w-0">
    <EngDocText :doc="doc" :images="images" @picture="large = $event" />
    <Dialog :open="!!large" :title="large?.alt || 'Picture'" size="2xl" @update:open="(v) => !v && (large = null)">
      <img v-if="large" :src="large.src" :alt="large.alt" class="mx-auto block h-auto max-w-full rounded-md" />
    </Dialog>
  </div>
</template>
