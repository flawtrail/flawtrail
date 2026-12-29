<script setup lang="ts">
import { Button, CodeSample, Segmented } from "@flawtrail/ui";

// How a receiver checks that a request came from here. The same code is in
// docs/WEBHOOKS.md, and a test runs it.
const language = ref<keyof typeof WEBHOOK_EXAMPLES>("node");
const copy = () => copyText(WEBHOOK_EXAMPLES[language.value], "Example copied");
</script>

<template>
  <div>
    <div class="mb-2 flex items-center justify-between gap-2">
      <Segmented
        v-model="language"
        size="xs"
        aria-label="Language of the example"
        :options="[
          { label: 'Node', value: 'node' },
          { label: 'Python', value: 'python' },
        ]"
      />
      <Button size="xs" variant="ghost" icon="copy" @click="copy">Copy</Button>
    </div>
    <CodeSample class="max-h-64">{{ WEBHOOK_EXAMPLES[language] }}</CodeSample>
    <p class="mt-1.5 text-xs text-muted">Verify the raw body, before it is parsed. The example rejects requests older than five minutes, to prevent replay attacks.</p>
  </div>
</template>
