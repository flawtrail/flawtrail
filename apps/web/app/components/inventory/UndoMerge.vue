<script setup lang="ts">
import { Button, Dialog, LoadingText, toast } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// Makes two assets again of what was merged, and says first what can't be moved back.
const props = defineProps<{ merge: { id: string; key: string } | null }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ done: [] }>();
type Preview = InternalApi["/api/inventory/merges/:id"]["get"];
const data = ref<Preview | null>(null);
const error = ref("");
const busy = ref(false);
async function load() {
  data.value = null;
  error.value = "";
  try {
    data.value = await api<Preview>(`/api/inventory/merges/${props.merge!.id}`, { quiet: true });
  } catch (e) {
    error.value = errorMessage(e);
  }
}
watch(open, (on) => on && props.merge && void load());
const LOST = ["services", "images", "notes", "findings"] as const;
const lost = computed(() => (data.value ? LOST.filter((k) => data.value!.lost[k]).map((k) => $t(`inventory.merge.parts.${k}`, { count: data.value!.lost[k] })) : []));
const stays = computed(() => (data.value?.stays ?? []).map((s) => factName(s.key, s.label)));
async function undo() {
  busy.value = true;
  error.value = "";
  try {
    await api(`/api/inventory/merges/${props.merge!.id}/undo`, { method: "POST", quiet: true });
    toast.success($t("inventory.merge.undone", { name: data.value!.gone.key }), { action: { label: $t("inventory.merge.show"), onClick: () => void navigateTo(`/inventory/${data.value!.gone.id}`) } });
    open.value = false;
    emit("done");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" size="sm" :title="$t('inventory.merge.undoTitle', { name: merge?.key ?? '' })" :description="$t('inventory.merge.undoHelp')">
    <div class="flex flex-col gap-3 text-sm text-ink-2">
      <LoadingText v-if="!data && !error">{{ $t("app.filter.loading") }}</LoadingText>
      <template v-else-if="data">
        <p v-if="stays.length">{{ $t("inventory.merge.stays", { name: data.kept.key }) }} <span class="font-medium text-ink">{{ stays.join(", ") }}</span></p>
        <p v-if="lost.length">{{ $t("inventory.merge.lost") }} <span class="font-medium text-ink">{{ lost.join(", ") }}</span></p>
      </template>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" icon="undo-2" :loading="busy" :disabled="!data" @click="undo">{{ $t("inventory.merge.undo") }}</Button>
    </template>
  </Dialog>
</template>
