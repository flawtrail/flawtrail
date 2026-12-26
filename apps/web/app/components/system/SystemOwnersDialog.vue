<script setup lang="ts">
import { Button, Dialog, toast } from "@flawtrail/ui";
import type { PickedOwner } from "./SystemOwnerPicker.vue";

// Who looks after a system. Its owners bring in the technical people themselves;
// who owns it is for whoever manages the systems.
const props = defineProps<{ system: { id: string; name: string; customer: { id: string } | null; owners: PickedOwner[] }; /** Everything, and not only the technical ones. */ all: boolean }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [] }>();
const { user } = useMe();
const owners = ref<PickedOwner[]>([]);
const saving = ref(false);
const error = ref("");
watch(open, (o) => {
  if (!o) return;
  owners.value = [...props.system.owners];
  error.value = "";
});
const changed = computed(() => ownersKey(owners.value) !== ownersKey(props.system.owners));
/** Somebody at the customer only finds their own. */
const customer = computed(() => (user.value?.outside ? undefined : (props.system.customer?.id ?? OWN_CUSTOMER)));

async function save() {
  saving.value = true;
  error.value = "";
  try {
    await api(`/api/systems/${props.system.id}/owners`, { method: "PUT", body: { owners: owners.value.map(({ kind, id, role }) => ({ kind, id, role })) }, quiet: true });
    toast.success("Saved. Everybody on it sees its findings now.");
    open.value = false;
    emit("saved");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="`Who looks after ${system.name}`" :description="all ? 'They see every finding that was released on it. An owner can also accept a risk.' : 'Add the people or groups who fix things here. They see every finding that was released on it, like you, and can work on the fixes.'">
    <SystemOwnerPicker v-model="owners" :customer="customer" :technical-only="!all" />
    <p v-if="error" class="mt-3 text-sm text-danger" role="alert">{{ error }}</p>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" :loading="saving" :disabled="!changed" @click="save">Save</Button>
    </template>
  </Dialog>
</template>
