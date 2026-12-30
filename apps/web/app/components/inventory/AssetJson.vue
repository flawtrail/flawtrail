<script setup lang="ts">
import { Button, CodeEditor, Dialog, LoadingText } from "@flawtrail/ui";

/** An asset as the file would have it, to look at and to copy from. */
const props = defineProps<{ asset: Pick<AssetDetail, "id" | "key"> }>();
const open = defineModel<boolean>("open", { default: false });
const json = ref("");
const failed = ref(false);
async function load() {
  failed.value = false;
  json.value = "";
  try {
    json.value = (await api<{ json: string }>(`/api/inventory/assets/${props.asset.id}/json`, { quiet: true })).json;
  } catch {
    failed.value = true;
  }
}
// It says how the asset is now, so it is read each time.
watch(open, (on) => on && load());
const { busy, save } = useAssetExport();
</script>

<template>
  <Dialog v-model:open="open" :title="$t('inventory.export.jsonOf', { name: asset.key })" size="xl">
    <LoadFailed v-if="failed" :title="$t('inventory.export.noJson')" :again="load" compact />
    <LoadingText v-else-if="!json">{{ $t("app.filter.loading") }}</LoadingText>
    <CodeEditor v-else :model-value="json" language="json" readonly :aria-label="$t('inventory.export.jsonOf', { name: asset.key })" class="sk-scroll max-h-[62dvh]" />
    <template #footer>
      <Button icon="copy" :disabled="!json" @click="copyText(json)">{{ $t("app.common.copy") }}</Button>
      <Button variant="primary" icon="file-down" :disabled="!json" :loading="!!busy" @click="save({ ids: [asset.id] }, 'json')">{{ $t("app.common.download") }}</Button>
    </template>
  </Dialog>
</template>
