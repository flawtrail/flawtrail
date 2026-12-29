<script setup lang="ts">
import { Button, Dialog, Select, TextArea, TextField, toast } from "@flawtrail/ui";
import { RETEST_MONTHS, everyMonths, CRITICALITIES, CRITICALITY_META, SYSTEM_KEY_PATTERN, SYSTEM_KINDS, SYSTEM_KIND_META } from "@flawtrail/core";
import type { SelectOption } from "@flawtrail/ui";
import type { PickedOwner } from "./SystemOwnerPicker.vue";

// Create a system, or edit one. The key prefixes references (PAY, PORTAL), so
// it's checked as you type; owners are set in the same step.

interface SystemValues {
  id: string;
  key: string;
  name: string;
  description: string;
  kind: string;
  criticality: string;
  dataLabel: string;
  environment: string;
  url: string;
  tags: string[];
  /** Tested again after so many months. Null: as the organisation says, 0: never. */
  retestMonths: number | null;
  customer: { id: string; name: string } | null;
  owners: PickedOwner[];
}

const props = defineProps<{ system?: SystemValues | null; /** Whose it is, when that is known. */ customer?: string }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [id: string] }>();

const blank = () => ({ key: "", name: "", description: "", kind: "web_app", criticality: "medium", dataLabel: "internal", environment: "production", url: "", tags: "", retest: "" });
const form = reactive(blank());
const { any: anyCustomer, choices: customerChoices, start: startCustomer } = useCustomers();
const { load } = useWorkspace();
const customer = ref("");
// Owners work where the system belongs.
function chooseCustomer(v: string | null | undefined) {
  if (!v || v === customer.value) return;
  customer.value = v;
  owners.value = [];
}
const owners = ref<PickedOwner[]>([]);
const saving = ref(false);
const keyTouched = ref(false);
const error = ref("");

watch(open, async (o) => {
  if (!o) return;
  const s = props.system;
  customer.value = s ? (s.customer?.id ?? OWN_CUSTOMER) : (props.customer ?? "");
  Object.assign(form, s ? { key: s.key, name: s.name, description: s.description, kind: s.kind, criticality: s.criticality, dataLabel: s.dataLabel, environment: s.environment, url: s.url, tags: s.tags.join(", "), retest: s.retestMonths === null ? "" : String(s.retestMonths) } : blank());
  owners.value = s ? [...s.owners] : [];
  keyTouched.value = !!s;
  error.value = "";
  if (customer.value || !anyCustomer.value) return;
  await load().catch(() => (error.value = "Couldn't load the customers. Close this and try again."));
  customer.value ||= startCustomer.value;
});

// Suggest a key from the name until someone types their own.
watch(
  () => form.name,
  (n) => {
    if (keyTouched.value) return;
    const words = n.toUpperCase().replace(/[^A-Z0-9 ]/g, "").split(/\s+/).filter(Boolean);
    form.key = (words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? "")).slice(0, 10);
  },
);
const keyError = computed(() => (form.key && !SYSTEM_KEY_PATTERN.test(form.key.trim().toUpperCase()) ? "Use 2–10 capital letters or digits, starting with a letter, like PAY or CRM2." : null));

const kindOptions: SelectOption[] = SYSTEM_KINDS.map((k) => ({ label: SYSTEM_KIND_META[k].label, value: k, icon: SYSTEM_KIND_META[k].icon }));
const criticalityOptions: SelectOption[] = CRITICALITIES.map((c) => ({ label: CRITICALITY_META[c].label, value: c, description: CRITICALITY_META[c].description }));
const retestOptions: SelectOption[] = [
  { label: "Organisation default", value: "" },
  ...RETEST_MONTHS.map((n) => ({ label: everyMonths(n), value: String(n) })),
  { label: "No reminder", value: "0" },
];
const labelOptions: SelectOption[] = [
  { label: "Public", value: "public" },
  { label: "Internal", value: "internal" },
  { label: "Confidential", value: "confidential" },
  { label: "Strictly confidential", value: "strictly-confidential" },
];

async function save() {
  error.value = "";
  if (!form.name.trim()) return void (error.value = "Give the system a name.");
  if (!props.system && anyCustomer.value && !customer.value) return void (error.value = "Choose which customer the system belongs to.");
  if (!form.key || keyError.value) return void (error.value = keyError.value ?? "Give the system a short key, like PAY.");
  saving.value = true;
  const body = {
    key: form.key.trim().toUpperCase(),
    name: form.name.trim(),
    description: form.description.trim(),
    kind: form.kind,
    criticality: form.criticality,
    dataLabel: form.dataLabel,
    environment: form.environment.trim(),
    url: form.url.trim(),
    tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
    retestMonths: form.retest === "" ? null : Number(form.retest),
  };
  const ownerBody = owners.value.map(({ kind, id, role }) => ({ kind, id, role }));
  try {
    let id: string;
    if (props.system) {
      id = props.system.id;
      await api(`/api/systems/${id}`, { method: "PATCH", body, quiet: true });
      if (ownersKey(owners.value) !== ownersKey(props.system.owners)) await api(`/api/systems/${id}/owners`, { method: "PUT", body: { owners: ownerBody }, quiet: true });
      toast.success(`Saved ${body.key}.`);
    } else {
      id = (await api<{ id: string }>("/api/systems", { method: "POST", body: { ...body, customerId: customerId(customer.value), owners: ownerBody }, quiet: true })).id;
      toast.success(`Added ${body.key} ${body.name}.`);
    }
    open.value = false;
    emit("saved", id);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="system ? `Edit ${system.key}` : 'New system'" :description="system ? undefined : 'An application, API, network or anything else you test.'" size="lg">
    <form id="system-form" class="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]" @submit.prevent="save">
      <TextField v-model="form.name" label="Name" placeholder="Customer portal" autofocus required />
      <TextField
        v-model="form.key"
        label="Key"
        placeholder="PORTAL"
        input-class="font-mono uppercase"
        :error="keyError"
        help="Short ID for lists and search"
        @update:model-value="keyTouched = true"
      />
      <div v-if="anyCustomer && !system" class="sm:col-span-2"><Select :model-value="customer" label="Customer" :options="customerChoices" placeholder="Choose a customer" @update:model-value="chooseCustomer" /></div>
      <Select v-model="form.kind" label="Type" :options="kindOptions" />
      <Select v-model="form.criticality" label="Criticality" :options="criticalityOptions" content-class="w-80" />
      <TextField v-model="form.environment" label="Environment" placeholder="production" />
      <Select v-model="form.dataLabel" label="Data classification" :options="labelOptions" />
      <div class="sm:col-span-2"><TextField v-model="form.url" label="URL" placeholder="https://portal.example.com" /></div>
      <div class="sm:col-span-2"><TextArea v-model="form.description" label="Description" :rows="3" placeholder="What it does, who uses it, and anything a tester should know." autosize /></div>
      <div class="sm:col-span-2"><Select v-model="form.retest" label="Test reminder" :options="retestOptions" help="The owner and the last engagement lead get one email when the system is due for a new test." /></div>
      <div class="sm:col-span-2"><TextField v-model="form.tags" label="Tags" placeholder="customer-facing, pci" help="Separate tags with commas." /></div>
      <div class="flex flex-col gap-1.5 sm:col-span-2">
        <span class="sk-label">Owners</span>
        <SystemOwnerPicker v-model="owners" :customer="customer || undefined" />
      </div>
      <p v-if="error" class="text-sm text-danger sm:col-span-2" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" type="submit" form="system-form" :loading="saving">{{ system ? "Save changes" : "Add system" }}</Button>
    </template>
  </Dialog>
</template>
