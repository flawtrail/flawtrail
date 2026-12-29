<script setup lang="ts">
import { Notice } from "@flawtrail/ui";

// While nothing is selected.
defineProps<{ gone: string | null }>();
</script>

<template>
  <div class="flex max-w-xl flex-col gap-3 text-sm text-ink-2">
    <Notice v-if="gone"><p><code class="font-mono">{{ gone }}</code> isn't in the report any more.</p></Notice>
    <p>Press something on a page to see its size, its line in the theme and why it is on that page.</p>
    <p>With the keyboard: go to the pages, then use the arrow keys. Up goes to what is around it, down to what is in it, left and right to what is beside it.</p>
    <p>Esc takes the selection away, and a second time closes the inspector.</p>
  </div>
</template>
