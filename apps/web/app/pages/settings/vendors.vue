<script setup lang="ts">
// Consultancies hired to test. Their people are added under People with
// "Works for" set; they reach only the engagements they're on.

useHead({ title: "Consultancies" });

interface Vendor {
  id: string;
  name: string;
  contactName: string;
  contactEmail: string;
  notes: string;
  archived: boolean;
  users: number;
  engagements: number;
  createdAt: string;
  updatedAt: string;
}
interface VendorDetail extends Vendor {
  people: { id: string; name: string; email: string; title: string; isActive: boolean; role: { key: string; name: string } }[];
  engagementList: { id: string; code: string; title: string; status: string; startDate: string | null; endDate: string | null }[];
}

const archived = ref(false);
const { data: vendors, error, refresh, pending } = canFail(await useFetch<Vendor[]>("/api/vendors", { query: computed(() => ({ archived: archived.value ? "1" : "0" })), default: () => [] }));

const emailError = (e: string) => (e.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()) ? "That doesn't look like an email address." : null);

// ── Create ──
const creating = ref(false);
const draft = reactive({ name: "", contactName: "", contactEmail: "", notes: "" });
function startCreate() {
  Object.assign(draft, { name: "", contactName: "", contactEmail: "", notes: "" });
  creating.value = true;
}
async function create() {
  if (!draft.name.trim() || emailError(draft.contactEmail)) return;
  const v = await api<Vendor>("/api/vendors", { method: "POST", body: { ...draft } });
  creating.value = false;
  toast.success(`Added ${v.name}`, { description: "Add its consultants under People and choose it under Works for." });
  await refresh();
}

// ── Detail ──
const selectedId = ref<string | null>(null);
const detail = ref<VendorDetail | null>(null);
async function refreshDetail() {
  const id = selectedId.value;
  const d = id ? await api<VendorDetail>(`/api/vendors/${id}`) : null;
  if (selectedId.value === id) detail.value = d;
}
watch(selectedId, () => {
  detail.value = null;
  void refreshDetail();
});
const sheetOpen = computed({ get: () => !!selectedId.value, set: (v) => !v && (selectedId.value = null) });
const edit = reactive({ name: "", contactName: "", contactEmail: "", notes: "" });
watch(detail, (d) => d && Object.assign(edit, { name: d.name, contactName: d.contactName, contactEmail: d.contactEmail, notes: d.notes }));
const editDirty = computed(() => {
  const d = detail.value;
  return !!d && (edit.name.trim() !== d.name || edit.contactName.trim() !== d.contactName || edit.contactEmail.trim().toLowerCase() !== d.contactEmail || edit.notes.trim() !== d.notes);
});
async function saveEdit() {
  if (!edit.name.trim() || emailError(edit.contactEmail)) return;
  await api(`/api/vendors/${selectedId.value}`, { method: "PATCH", body: { name: edit.name.trim(), contactName: edit.contactName.trim(), contactEmail: edit.contactEmail.trim(), notes: edit.notes.trim() } });
  toast.success(`Saved ${edit.name.trim()}`);
  await Promise.all([refresh(), refreshDetail()]);
}
async function setArchived(v: { id: string; name: string }, value: boolean) {
  await api(`/api/vendors/${v.id}`, { method: "PATCH", body: { archived: value } });
  toast.success(value ? `Archived ${v.name}` : `Restored ${v.name}`, { description: value ? "You can no longer choose it. Its consultants keep their accounts. Deactivate them under People when the contract ends." : undefined });
  selectedId.value = null;
  await refresh();
}
const activePeople = computed(() => detail.value?.people.filter((p) => p.isActive).length ?? 0);
</script>

<template>
  <AppPage title="Consultancies" description="Companies you hire to do tests. Their consultants only see the engagements they're added to. Reports name the consultancy that did the work.">
    <template #actions>
      <Button variant="primary" icon="plus" @click="startCreate">Add consultancy</Button>
    </template>

    <div class="mb-3 flex justify-end">
      <Segmented
        :model-value="archived ? 'archived' : 'active'"
        size="xs"
        aria-label="Consultancies to show"
        :options="[
          { label: 'Current', value: 'active' },
          { label: 'Archived', value: 'archived' },
        ]"
        @update:model-value="(v) => (archived = v === 'archived')"
      />
    </div>

    <table v-if="vendors.length" aria-label="Consultancies" class="sk-table sk-directory table-fixed">
      <thead>
        <tr>
          <th>Consultancy</th>
          <th class="hidden @[29rem]/page:table-cell">Contact</th>
          <th class="w-20 text-right">People</th>
          <th class="hidden w-28 text-right @[38rem]/page:table-cell">Engagements</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="v in vendors" :key="v.id" data-href @click="selectedId = v.id">
          <td class="py-2">
            <p class="font-medium text-ink [overflow-wrap:anywhere]"><button type="button" class="text-left">{{ v.name }}</button></p>
            <p v-if="v.notes" class="line-clamp-2 text-xs text-muted [overflow-wrap:anywhere]" :title="v.notes">{{ v.notes }}</p>
          </td>
          <td class="hidden @[29rem]/page:table-cell">
            <p class="truncate text-ink-2">{{ v.contactName || "—" }}</p>
            <p v-if="v.contactEmail" class="text-xs text-muted [overflow-wrap:anywhere]">{{ v.contactEmail }}</p>
          </td>
          <td class="text-right tabular-nums text-ink-2">{{ v.users }}</td>
          <td class="hidden text-right tabular-nums text-ink-2 @[38rem]/page:table-cell">{{ v.engagements }}</td>
        </tr>
      </tbody>
    </table>
    <LoadFailed v-else-if="error" title="Couldn't load the consultancies" :again="refresh" />
    <EmptyState
      v-else-if="!pending"
      icon="handshake"
      :title="archived ? 'Nothing archived' : 'No consultancies yet'"
      :description="archived ? 'Archived consultancies are listed here.' : 'Add the companies you hire for pentests, then add their consultants under People.'"
      compact
    >
      <Button v-if="!archived" variant="primary" icon="plus" @click="startCreate">Add consultancy</Button>
    </EmptyState>

    <Dialog v-model:open="creating" title="Add consultancy" size="md">
      <form class="flex flex-col gap-4" @submit.prevent="create">
        <TextField v-model="draft.name" label="Name" placeholder="e.g. Fjord Security AS" autofocus required />
        <div class="grid gap-3 sm:grid-cols-2">
          <TextField v-model="draft.contactName" label="Contact person" />
          <TextField v-model="draft.contactEmail" label="Contact email" type="email" :error="emailError(draft.contactEmail)" />
        </div>
        <TextArea v-model="draft.notes" label="Notes" :rows="3" placeholder="Contract, framework agreement, rates, specialities" />
      </form>
      <template #footer>
        <Button variant="ghost" @click="creating = false">Cancel</Button>
        <Button variant="primary" :disabled="!draft.name.trim() || !!emailError(draft.contactEmail)" @click="create">Add consultancy</Button>
      </template>
    </Dialog>

    <Sheet v-model:open="sheetOpen" :title="detail?.name ?? ''" width-class="w-[min(94vw,520px)]">
      <div v-if="detail" class="flex flex-col gap-6 px-5 py-5">
        <form class="flex flex-col gap-4" @submit.prevent="saveEdit">
          <TextField v-model="edit.name" label="Name" :error="edit.name.trim() ? null : 'Enter a name.'" />
          <div class="grid gap-3 sm:grid-cols-2">
            <TextField v-model="edit.contactName" label="Contact person" />
            <TextField v-model="edit.contactEmail" label="Contact email" type="email" :error="emailError(edit.contactEmail)" />
          </div>
          <TextArea v-model="edit.notes" label="Notes" :rows="3" />
          <div class="flex justify-end">
            <Button type="submit" size="sm" variant="primary" :disabled="!editDirty || !edit.name.trim() || !!emailError(edit.contactEmail)">Save</Button>
          </div>
        </form>

        <section>
          <div class="mb-2 flex items-baseline justify-between gap-2">
            <h3 class="text-sm font-semibold text-ink">People</h3>
            <NuxtLink to="/settings/people" class="text-xs text-muted hover:text-ink">Manage under People</NuxtLink>
          </div>
          <ul v-if="detail.people.length" class="divide-y divide-line border-y border-line">
            <li v-for="p in detail.people" :key="p.id" :class="['flex items-center gap-3 py-2', !p.isActive && 'sk-past grayscale']">
              <Avatar :name="p.name" :size="24" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm text-ink">{{ p.name }}</p>
                <p class="truncate text-xs text-muted">{{ p.title || p.email }}</p>
              </div>
              <span class="text-xs text-muted">{{ p.isActive ? p.role.name : "Deactivated" }}</span>
            </li>
          </ul>
          <p v-else class="text-sm text-muted">No consultants yet. Add them under People and choose {{ detail.name }} under Works for.</p>
        </section>

        <section>
          <h3 class="mb-2 text-sm font-semibold text-ink">Engagements</h3>
          <ul v-if="detail.engagementList.length" class="divide-y divide-line border-y border-line">
            <li v-for="e in detail.engagementList" :key="e.id">
              <NuxtLink :to="`/engagements/${e.id}`" class="flex items-center gap-3 py-2 text-sm hover:bg-hover">
                <RefTag :value="e.code" />
                <span class="min-w-0 flex-1 truncate text-ink">{{ e.title }}</span>
                <EngagementStatusBadge :status="e.status" />
              </NuxtLink>
            </li>
          </ul>
          <p v-else class="text-sm text-muted">No engagements yet. Choose the consultancy when you create one.</p>
        </section>

        <section class="flex flex-col items-start gap-2 border-t border-line pt-5">
          <template v-if="!detail.archived">
            <Button variant="ghost" icon="archive" @click="setArchived(detail, true)">Archive</Button>
            <p class="text-xs text-muted">
              You can no longer choose it for new engagements. Delivered reports keep its name.
              <template v-if="activePeople"> {{ plural(activePeople, "consultant") }} can still sign in. Deactivate them under People.</template>
            </p>
          </template>
          <Button v-else variant="secondary" icon="archive-restore" @click="setArchived(detail, false)">Restore</Button>
        </section>
      </div>
    </Sheet>
  </AppPage>
</template>
