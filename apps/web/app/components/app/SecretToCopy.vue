<script setup lang="ts">
import { Button, Field } from "@flawtrail/ui";

/** Something that is shown once, to copy or to read aloud. `whole`: all of it can be seen, also when it is long. */
defineProps<{ label: string; value: string; whole?: boolean }>();
</script>

<template>
  <Field :label="label">
    <div class="flex gap-2">
      <code :class="['sk-input min-w-0 flex-1 select-all font-mono text-ink', whole ? 'flex h-auto items-center py-1.5 text-sm' : 'truncate text-xs leading-[2.125rem]']">{{ value }}</code>
      <Button variant="secondary" icon="copy" :aria-label="`Copy: ${label}`" @click="copyText(value)">Copy</Button>
    </div>
  </Field>
</template>
