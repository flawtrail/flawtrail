<script setup lang="ts">
import { Button, Icon } from "@flawtrail/ui";

// The password that opens the PDFs of an engagement, hidden until somebody wants it.
const props = defineProps<{ engagementId: string }>();
const shown = ref("");
const busy = ref(false);

async function read(): Promise<string> {
  if (shown.value) return shown.value;
  busy.value = true;
  try {
    return await readPdfPassword(props.engagementId);
  } catch {
    // api() said why.
    return "";
  } finally {
    busy.value = false;
  }
}
async function toggle() {
  shown.value = shown.value ? "" : await read();
}
async function copy() {
  const password = await read();
  // To copy it by hand, when the browser doesn't let us.
  if (password && !(await copyText(password, "Password copied"))) shown.value = password;
}
</script>

<template>
  <div class="flex items-center gap-2 rounded-md bg-sunken py-1.5 pl-3 pr-1.5">
    <Icon name="lock" :size="14" class="shrink-0 text-muted" />
    <div class="min-w-0 flex-1">
      <p class="text-xs text-muted">Password for the PDF</p>
      <p v-if="shown" class="select-all break-all font-mono text-sm text-ink">{{ shown }}</p>
      <p v-else class="font-mono text-sm tracking-widest text-ink-2"><span aria-hidden="true">••••••••</span><span class="sr-only">Hidden</span></p>
    </div>
    <Button size="xs" variant="ghost" square :icon="shown ? 'eye-off' : 'eye'" :aria-label="shown ? 'Hide the password' : 'Show the password'" :title="shown ? 'Hide the password' : 'Show the password'" :disabled="busy" class="max-sm:size-9" @click="toggle" />
    <Button size="xs" variant="ghost" square icon="copy" aria-label="Copy the password" title="Copy the password" :disabled="busy" class="max-sm:size-9" @click="copy" />
  </div>
</template>
