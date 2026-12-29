<script setup lang="ts">
import { Button, Dialog, Select, TextArea, TextField, toast } from "@flawtrail/ui";

// Add a customer, or change what is known about one. The key begins the codes
// of its engagements (NORD-26-001), so it is suggested from the name.

interface CustomerValues { id: string; key: string; name: string; contactName: string; contactEmail: string; notes: string; theme: { id: string } | null }
const props = defineProps<{ customer?: CustomerValues | null }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [id: string] }>();

const { data: ws, load } = useWorkspace();
const { refresh: refreshMe } = useMe();
const form = reactive({ name: "", key: "", contactName: "", contactEmail: "", notes: "", themeId: "none" });
const keyTouched = ref(false);
const saving = ref(false);
const error = ref("");

watch(open, (o) => {
  if (!o) return;
  const c = props.customer;
  Object.assign(form, { name: c?.name ?? "", key: c?.key ?? "", contactName: c?.contactName ?? "", contactEmail: c?.contactEmail ?? "", notes: c?.notes ?? "", themeId: c?.theme?.id ?? "none" });
  keyTouched.value = !!c;
  error.value = "";
  void load().catch(() => null);
});
watch(
  () => form.name,
  (n) => {
    if (keyTouched.value) return;
    const words = n.toUpperCase().normalize("NFD").replace(/Ø/g, "O").replace(/Æ/g, "AE").replace(/[^A-Z0-9 ]/g, "").split(/\s+/).filter((w) => /^[A-Z]/.test(w));
    form.key = (words[0] ?? "").slice(0, 5);
  },
);
const keyError = computed(() => (form.key && !/^[A-Za-z][A-Za-z0-9]{1,9}$/.test(form.key.trim()) ? "Use 2–10 letters or digits, starting with a letter." : null));
const example = computed(() => `${(form.key.trim() || "NORD").toUpperCase()}-${String(new Date().getFullYear()).slice(2)}-001`);
const themeOptions = computed(() => [{ value: "none", label: "Default theme" }, ...(ws.value?.themes ?? []).map((t) => ({ value: t.id, label: t.name }))]);

async function save() {
  if (!form.name.trim() || !form.key.trim() || keyError.value || saving.value) return;
  saving.value = true;
  error.value = "";
  const body = { name: form.name.trim(), key: form.key.trim().toUpperCase(), contactName: form.contactName.trim(), contactEmail: form.contactEmail.trim(), notes: form.notes.trim(), themeId: form.themeId === "none" ? null : form.themeId };
  try {
    const id = props.customer?.id ?? (await api<{ id: string }>("/api/customers", { method: "POST", body, quiet: true })).id;
    if (props.customer) await api(`/api/customers/${id}`, { method: "PATCH", body, quiet: true });
    // The menu and every choice of a customer know of it at once.
    await Promise.all([load(true), refreshMe()]);
    open.value = false;
    toast.success(props.customer ? `Saved ${body.name}` : `Added ${body.name}`);
    emit("saved", id);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="customer ? `Edit ${customer.name}` : 'New customer'" :description="customer ? undefined : 'People at this customer only see what you deliver to them, never your other customers.'" size="md">
    <form id="customer-form" class="flex flex-col gap-4" @submit.prevent="save">
      <div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <TextField v-model="form.name" label="Name" placeholder="e.g. Nordlys Energi" autofocus required />
        <TextField v-model="form.key" label="Key" placeholder="NORD" input-class="font-mono uppercase" :error="keyError" :help="`Codes: ${example}`" @update:model-value="keyTouched = true" />
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <TextField v-model="form.contactName" label="Contact person" />
        <TextField v-model="form.contactEmail" label="Contact email" type="email" />
      </div>
      <Select v-model="form.themeId" label="Report theme" :options="themeOptions" help="Used for new engagements for this customer." />
      <TextArea v-model="form.notes" label="Notes" :rows="3" autosize placeholder="Contract, rates, report preferences" help="Only visible to your organisation." />
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" type="submit" form="customer-form" :loading="saving" :disabled="!form.name.trim() || !form.key.trim() || !!keyError">{{ customer ? "Save changes" : "Add customer" }}</Button>
    </template>
  </Dialog>
</template>
