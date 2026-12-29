<script setup lang="ts">
import { Notice } from "@flawtrail/ui";
import { computed } from "vue";
import type { DevState } from "../src/commands/dev";

// What is wrong with the theme, with the file and the line, while the pages below
// show how it was when it last worked.
const props = defineProps<{ problems: DevState["problems"]; notes: DevState["notes"]; behind: boolean }>();
const place = (p: { file: string; line?: number }) => (p.line ? `${p.file}:${p.line}` : p.file);
const title = computed(() => `${props.problems.length === 1 ? "1 problem" : `${props.problems.length} problems`}${props.behind ? ". The pages are from before it." : "."}`);
</script>

<template>
  <div role="status">
    <Notice v-if="problems.length" tone="danger" class="m-3">
      <h2 class="font-semibold">{{ title }}</h2>
      <ul class="mt-1.5 flex max-h-40 flex-col gap-1.5 overflow-y-auto" tabindex="0" role="group" aria-label="Problems">
        <li v-for="(p, i) in problems" :key="i" class="[overflow-wrap:anywhere]"><code class="mr-2 font-mono text-xs font-semibold">{{ place(p) }}</code>{{ p.message }}</li>
      </ul>
    </Notice>
    <Notice v-else-if="notes.length" class="m-3">
      <ul class="flex max-h-32 flex-col gap-1.5 overflow-y-auto" tabindex="0" role="group" aria-label="What does nothing">
        <li v-for="(p, i) in notes" :key="i" class="[overflow-wrap:anywhere]"><code class="mr-2 font-mono text-xs font-semibold">{{ place(p) }}</code>{{ p.message }}</li>
      </ul>
    </Notice>
  </div>
</template>
