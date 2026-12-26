<script setup lang="ts">
import { Button, CodeSample, Segmented, toast } from "@flawtrail/ui";

// How a receiver checks that a request came from here. The same code is in
// docs/WEBHOOKS.md, and a test runs it.
const language = ref<keyof typeof WEBHOOK_EXAMPLES>("node");
async function copy() {
  try {
    await navigator.clipboard.writeText(WEBHOOK_EXAMPLES[language.value]);
    toast.success("Example copied");
  } catch {
    toast.error("Couldn't copy", { description: "Select the text and copy it by hand." });
  }
}
</script>

<template>
  <div>
    <div class="mb-2 flex items-center justify-between gap-2">
      <Segmented
        v-model="language"
        size="xs"
        :options="[
          { label: 'Node', value: 'node' },
          { label: 'Python', value: 'python' },
        ]"
      />
      <Button size="xs" variant="ghost" icon="copy" @click="copy">Copy</Button>
    </div>
    <CodeSample class="max-h-64">{{ WEBHOOK_EXAMPLES[language] }}</CodeSample>
    <p class="mt-1.5 text-xs text-muted">Check the raw body, before anything parses it. Requests older than five minutes are refused, so a copied one can't be sent again later.</p>
  </div>
</template>
