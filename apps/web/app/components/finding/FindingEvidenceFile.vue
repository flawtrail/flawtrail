<script setup lang="ts">
import { fileSize, type FileShape } from "@flawtrail/core";
import { Button, Icon } from "@flawtrail/ui";

// A file that is evidence. A PDF opens in a tab of its own. Text is shown here
// as plain text and never as what it is, because a page or a script that proves
// something could also do something. Everything else is only for downloading.

const props = defineProps<{ assetId: string; file: { name: string; size: number; shape: FileShape } | null }>();

const open = ref(false);
const text = ref<{ text: string; more: boolean } | null>(null);
const loading = ref(false);
async function show() {
  if (text.value) return void (open.value = !open.value);
  loading.value = true;
  try {
    text.value = await api<{ text: string; more: boolean }>(`${findingAssetUrl(props.assetId)}/text`);
    open.value = true;
  } catch {
    // Said already.
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="min-w-0">
    <div class="flex min-w-0 items-center gap-2 rounded-md border border-line py-1 pl-2.5 pr-1 text-sm text-ink-2">
      <Icon :name="file?.shape === 'text' ? 'file-code-2' : file?.shape === 'capture' ? 'activity' : file?.shape === 'unknown' ? 'file' : 'file-text'" :size="14" class="shrink-0 text-muted" />
      <span class="min-w-0 truncate" :title="file?.name">{{ file?.name || $t("findings.evidenceFile.attached") }}</span>
      <span v-if="file" class="mr-auto shrink-0 text-xs tabular-nums text-faint">{{ fileSize(file.size) }}</span>
      <Button v-if="file?.shape === 'text'" size="xs" variant="ghost" :icon="open ? 'chevron-up' : 'chevron-down'" :loading="loading" :aria-expanded="open" @click="show">{{ open ? $t("findings.evidenceFile.hide") : $t("findings.evidenceFile.show") }}</Button>
      <Button v-if="file?.shape === 'pdf'" size="xs" variant="ghost" icon="external-link" as="a" :href="findingAssetUrl(assetId)" target="_blank" rel="noopener">{{ $t("findings.evidenceFile.open") }}</Button>
      <Button v-else size="xs" variant="ghost" icon="download" as="a" :href="findingAssetUrl(assetId)" download>{{ $t("findings.evidenceFile.download") }}</Button>
    </div>
    <div v-if="open && text" class="mt-1.5">
      <FindingEvidenceText :model-value="text.text" :label="$t('findings.evidenceFile.text')" quiet fold />
      <p v-if="text.more" class="mt-1 text-xs text-muted">{{ $t("findings.evidenceFile.start") }}</p>
    </div>
  </div>
</template>
