<script setup lang="ts">
import { ENGAGEMENT_TYPES, ENGAGEMENT_TYPE_META } from "@flawtrail/core";
import { DatePicker, Button, Checkbox, Dialog, Select, TextArea, TextField } from "@flawtrail/ui";

// Plan a new engagement: what is tested, when, by whom and against which
// checklists. The report sections, the lead and the code are set up at once.
const props = defineProps<{ /** Who it is for, when that is known. */ customer?: string; /** What a link here filled in. */ title?: string; type?: string }>();
const open = defineModel<boolean>("open", { default: false });

const { user } = useMe();
const { data: ws, load } = useWorkspace();
const { any: anyCustomer, choices: customerChoices, start: startCustomer, list: customers } = useCustomers();
interface Vendor { id: string; name: string; archived: boolean }
interface ChecklistTemplate { id: string; name: string; description: string; items: number }
const vendors = ref<Vendor[]>([]);
const checklists = ref<ChecklistTemplate[]>([]);

const blank = () => ({ customer: props.customer ?? "", title: props.title ?? "", type: ENGAGEMENT_TYPES.find((t) => t === props.type) ?? ("web_app" as string), startDate: "", endDate: "", leadId: user.value?.id ?? "", systemIds: [] as string[], vendorId: "none", themeId: "", checklistTemplateIds: [] as string[], summary: "" });
const draft = reactive(blank());
const saving = ref(false);
const error = ref<string | null>(null);

watch(open, async (v) => {
  if (!v) return;
  Object.assign(draft, blank());
  error.value = null;
  await Promise.all([
    load(),
    $fetch<Vendor[]>("/api/vendors").then((r) => (vendors.value = r.filter((x) => !x.archived))),
    $fetch<ChecklistTemplate[]>("/api/checklist-templates").then((r) => (checklists.value = r)),
  ]).catch(() => (error.value = "Couldn't load everything you can choose here. Close this and try again."));
  draft.customer ||= startCustomer.value;
  draft.themeId ||= defaultTheme();
});
const forCustomer = computed(() => customerId(draft.customer));
const defaultTheme = () => {
  const themes = ws.value?.themes ?? [];
  const theirs = customers.value.find((c) => c.id === forCustomer.value)?.themeId;
  return (themes.find((t) => t.id === theirs) ?? themes.find((t) => t.isDefault) ?? themes[0])?.id ?? "";
};
const systems = computed(() => (ws.value?.systems ?? []).filter((s) => s.customerId === forCustomer.value));
// Another customer has other systems, maybe another theme, and not everybody works for it.
watch(
  () => draft.customer,
  () => {
    draft.systemIds = draft.systemIds.filter((id) => systems.value.some((s) => s.id === id));
    if (!leadOptions.value.some((l) => l.value === draft.leadId)) draft.leadId = "";
    draft.themeId = defaultTheme();
  },
);

// A checklist that fits the type is ticked for you until you choose yourself.
const touchedChecklists = ref(false);
const CHECKLIST_HINT: Record<string, RegExp> = { web_app: /web/i, api: /api/i, mobile_app: /mobile|masvs/i };
watch(
  () => [draft.type, checklists.value.length] as const,
  ([type]) => {
    if (touchedChecklists.value) return;
    const hint = CHECKLIST_HINT[type];
    draft.checklistTemplateIds = hint ? checklists.value.filter((c) => hint.test(c.name)).map((c) => c.id) : [];
  },
);
function toggleChecklist(id: string, on: boolean) {
  touchedChecklists.value = true;
  draft.checklistTemplateIds = on ? [...draft.checklistTemplateIds, id] : draft.checklistTemplateIds.filter((x) => x !== id);
}

const typeOptions = ENGAGEMENT_TYPES.map((t) => ({ value: t, label: ENGAGEMENT_TYPE_META[t].label, icon: ENGAGEMENT_TYPE_META[t].icon }));
const leadOptions = computed(() => (ws.value?.people ?? []).filter((p) => worksForCustomer(p, forCustomer.value)).map((p) => ({ value: p.id, label: p.name, description: [p.title, p.vendor].filter(Boolean).join(", ") })));
const vendorOptions = computed(() => [{ value: "none", label: "In-house team" }, ...vendors.value.map((v) => ({ value: v.id, label: v.name }))]);
const themeOptions = computed(() => (ws.value?.themes ?? []).map((t) => ({ value: t.id, label: t.name, description: t.isDefault ? "Default" : t.description })));
const noCustomer = computed(() => anyCustomer.value && !draft.customer);
const datesWrong = computed(() => !!draft.startDate && !!draft.endDate && draft.endDate < draft.startDate);

async function create() {
  if (!draft.title.trim() || datesWrong.value || noCustomer.value || saving.value) return;
  saving.value = true;
  error.value = null;
  try {
    const r = await api<{ id: string; code: string }>("/api/engagements", {
      method: "POST",
      quiet: true,
      body: {
        title: draft.title,
        type: draft.type,
        customerId: forCustomer.value,
        summary: draft.summary,
        startDate: draft.startDate || null,
        endDate: draft.endDate || null,
        leadId: draft.leadId || null,
        systemIds: draft.systemIds,
        vendorId: draft.vendorId === "none" ? null : draft.vendorId,
        themeId: draft.themeId || null,
        checklistTemplateIds: draft.checklistTemplateIds,
      },
    });
    open.value = false;
    toast.success(`Created ${r.code}`, { description: "Next, add the scope and team." });
    await navigateTo(`/engagements/${r.id}`);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" title="New engagement" description="You can change everything later." size="lg">
    <form class="flex flex-col gap-4" @submit.prevent="create">
      <TextField v-model="draft.title" label="Title" placeholder="e.g. Customer portal, spring release" autofocus required />
      <Select v-if="anyCustomer" v-model="draft.customer" label="Customer" :options="customerChoices" placeholder="Choose a customer" />
      <div class="grid gap-3 sm:grid-cols-2">
        <Select v-model="draft.type" label="Type of test" :options="typeOptions" />
        <Select v-model="draft.leadId" label="Lead" :options="leadOptions" placeholder="Choose the lead" />
      </div>
      <DatePicker v-model="draft.startDate" v-model:end="draft.endDate" range label="Testing window" :error="datesWrong ? 'The end date is before the start date.' : null" />
      <EngSystemPicker v-model="draft.systemIds" :systems="systems" label="Systems under test" :help="forCustomer ? 'Only systems of this customer.' : 'Their owners get the findings once the report is delivered.'" />
      <div class="grid gap-3 sm:grid-cols-2">
        <Select v-model="draft.vendorId" label="Testing done by" :options="vendorOptions" />
        <Select v-model="draft.themeId" label="Report theme" :options="themeOptions" />
      </div>
      <fieldset v-if="checklists.length" class="flex flex-col gap-2">
        <legend class="sk-label mb-1.5">Checklists</legend>
        <Checkbox v-for="c in checklists" :key="c.id" :model-value="draft.checklistTemplateIds.includes(c.id)" :label="c.name" :help="`${plural(c.items, 'check')}. ${c.description}`" @update:model-value="(v: boolean) => toggleChecklist(c.id, v)" />
      </fieldset>
      <TextArea v-model="draft.summary" label="Summary" placeholder="What is being tested and why. Shown to the team and in the report." :rows="3" autosize />
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <button type="submit" class="hidden" />
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" :loading="saving" :disabled="!draft.title.trim() || datesWrong || noCustomer" @click="create">Create engagement</Button>
    </template>
  </Dialog>
</template>
