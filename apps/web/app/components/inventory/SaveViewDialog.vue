<script setup lang="ts">
import { Button, Checkbox, Dialog, TextField, toast } from "@flawtrail/ui";

const props = defineProps<{ customer: string; /** The filters and the order, as the page's address has them. */ query: Record<string, string | undefined>; shares: boolean }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [id: string] }>();
const name = ref("");
const shared = ref(false);
const busy = ref(false);
watch(open, (on) => on && ([name.value, shared.value] = ["", false]));
async function save() {
  if (!name.value.trim()) return;
  busy.value = true;
  try {
    const { id } = await api<{ id: string }>("/api/inventory/views", { method: "POST", body: { customer: props.customer, name: name.value.trim(), shared: shared.value, query: props.query } });
    toast.success($t("inventory.views.saved"));
    open.value = false;
    emit("saved", id);
  } catch {
    // Said already.
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="$t('inventory.views.saveTitle')" :description="$t('inventory.views.saveHelp')" size="sm">
    <form id="view-form" class="flex flex-col gap-4" @submit.prevent="save">
      <TextField v-model="name" :label="$t('inventory.views.name')" :placeholder="$t('inventory.views.namePlaceholder')" :maxlength="80" autofocus />
      <Checkbox v-if="shares" v-model="shared" :label="$t('inventory.views.shared')" :help="$t('inventory.views.sharedHelp')" />
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" type="submit" form="view-form" :loading="busy" :disabled="!name.trim()">{{ $t("inventory.views.save") }}</Button>
    </template>
  </Dialog>
</template>
