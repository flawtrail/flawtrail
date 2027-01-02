<script setup lang="ts">
import { Button, Checkbox, Dialog, TextField, toast } from "@flawtrail/ui";

// Keeps a list under a name, or gives a view that is there already another one.
const props = defineProps<{
  customer: string;
  /** A new one: the filters and the order, as the page's address has them. */
  query?: Record<string, string | undefined>;
  /** And what it could be called. */
  suggested?: string;
  /** One that is there already. */
  view?: SavedView;
  /** Whether they may save one for everybody. */
  shares: boolean;
}>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [id: string] }>();
const name = ref("");
const shared = ref(false);
const busy = ref(false);
const field = useTemplateRef<{ focus: () => void; select: () => void }>("field");
watch(open, (on) => {
  if (!on) return;
  name.value = props.view?.name ?? props.suggested ?? "";
  shared.value = props.view?.shared ?? false;
  // The dialog puts the focus there first. Whoever wants another name writes over this one.
  setTimeout(() => field.value?.select(), 60);
});
async function save() {
  if (!name.value.trim()) return;
  busy.value = true;
  const said = { name: name.value.trim(), shared: shared.value };
  try {
    const id = props.view
      ? await api(`/api/inventory/views/${props.view.id}`, { method: "PATCH", body: said }).then(() => props.view!.id)
      : (await api<{ id: string }>("/api/inventory/views", { method: "POST", body: { customer: props.customer, query: props.query, ...said } })).id;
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
  <Dialog v-model:open="open" :title="$t(view ? 'inventory.views.editTitle' : 'inventory.views.saveTitle')" :description="view ? undefined : $t('inventory.views.saveHelp')" size="sm">
    <form :id="view ? 'view-edit' : 'view-form'" class="flex flex-col gap-4" @submit.prevent="save">
      <TextField ref="field" v-model="name" :label="$t('inventory.views.name')" :placeholder="$t('inventory.views.namePlaceholder')" :maxlength="80" autofocus />
      <Checkbox v-if="view ? view.mine && (shares || view.shared) : shares" v-model="shared" :label="$t('inventory.views.shared')" :help="$t('inventory.views.sharedHelp')" />
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" type="submit" :form="view ? 'view-edit' : 'view-form'" :loading="busy" :disabled="!name.trim()">{{ $t(view ? "app.common.save" : "inventory.views.save") }}</Button>
    </template>
  </Dialog>
</template>
