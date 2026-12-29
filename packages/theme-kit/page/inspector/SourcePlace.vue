<script setup lang="ts">
import { Button } from "@flawtrail/ui";
import { ref } from "vue";
import { placeOf, type Source } from "../../src/inspection";
import { useActions } from "./actions";

// A place in the theme's folder, to open or to copy.
const props = defineProps<{ source: Source }>();
const { open } = useActions();
const copied = ref(false);
let timer = 0;
async function copy() {
  await navigator.clipboard.writeText(placeOf(props.source));
  copied.value = true;
  clearTimeout(timer);
  timer = window.setTimeout(() => (copied.value = false), 2000);
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1">
    <code class="font-mono text-xs text-ink [overflow-wrap:anywhere]">{{ placeOf(source) }}</code>
    <span class="inline-flex items-center gap-1">
      <Button v-if="open" size="xs" icon="external-link" @click="open(source)">Open source</Button>
      <Button size="xs" variant="ghost" square :icon="copied ? 'check' : 'copy'" :aria-label="`Copy ${placeOf(source)}`" @click="copy" />
      <span role="status" :class="copied ? 'text-xs text-muted' : 'sr-only'">{{ copied ? "Copied" : "" }}</span>
    </span>
  </div>
</template>
