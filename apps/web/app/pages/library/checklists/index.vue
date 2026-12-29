<script setup lang="ts">
// Test checklists (WSTG, API Top 10, MASVS …). An engagement copies the
// items when it starts a checklist, so editing one here never changes a
// checklist already in use.

useHead({ title: "Checklists" });

interface ChecklistRow {
  id: string;
  name: string;
  description: string;
  archived: boolean;
  items: number;
  sections: string[];
  usedBy: number;
  updatedAt: string;
}
const { can } = useMe();
const canEdit = computed(() => can("library.manage"));
const archived = ref(false);
const { data: rows, error, refresh, pending } = canFail(await useFetch<ChecklistRow[]>("/api/checklist-templates", { query: computed(() => ({ archived: archived.value ? "1" : "0" })), default: () => [] }));

const creating = ref(false);
const form = reactive({ name: "", description: "" });
const busy = ref(false);
async function create() {
  if (!form.name.trim()) return;
  busy.value = true;
  try {
    const c = await api<{ id: string }>("/api/checklist-templates", { method: "POST", body: { name: form.name.trim(), description: form.description.trim() } });
    creating.value = false;
    await navigateTo(`/library/checklists/${c.id}`);
  } finally {
    busy.value = false;
  }
}
function startNew() {
  Object.assign(form, { name: "", description: "" });
  creating.value = true;
}
const open = (c: ChecklistRow) => navigateTo(`/library/checklists/${c.id}`);
</script>

<template>
  <PageBody width="lg">
    <PageHeader title="Checklists" description="Test cases to work through in an engagement, such as the OWASP testing guide. Each engagement gets its own copy, so changes here don't affect checklists already in use.">
      <Button v-if="canEdit" variant="primary" icon="plus" @click="startNew">New checklist</Button>
    </PageHeader>

    <div class="mb-3 flex justify-end">
      <Segmented
        :model-value="archived ? 'archived' : 'active'"
        size="xs"
        aria-label="Checklists to show"
        :options="[
          { label: 'In use', value: 'active' },
          { label: 'Archived', value: 'archived' },
        ]"
        @update:model-value="(v) => (archived = v === 'archived')"
      />
    </div>

    <table v-if="rows.length" aria-label="Checklists" class="sk-table sk-directory table-fixed">
      <thead>
        <tr>
          <th>Checklist</th>
          <th class="hidden @[40rem]/page:table-cell">Sections</th>
          <th class="w-16 text-right">Items</th>
          <th class="hidden w-32 text-right @[32rem]/page:table-cell">Used by</th>
          <th class="hidden w-28 text-right @[52rem]/page:table-cell">Updated</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="c in rows" :key="c.id" data-href @click="open(c)">
          <td class="py-2">
            <p class="font-semibold text-ink [overflow-wrap:anywhere]"><NuxtLink :to="`/library/checklists/${c.id}`" @click.stop>{{ c.name }}</NuxtLink></p>
            <p v-if="c.description" class="mt-0.5 text-xs text-muted line-clamp-2 [overflow-wrap:anywhere]" :title="c.description">{{ c.description }}</p>
          </td>
          <td class="hidden @[40rem]/page:table-cell">
            <p class="line-clamp-2 text-xs text-muted [overflow-wrap:anywhere]" :title="c.sections.join(', ')">{{ c.sections.length ? c.sections.join(", ") : "No sections" }}</p>
          </td>
          <td class="text-right tabular-nums text-ink-2">{{ c.items }}</td>
          <td class="hidden text-right text-xs tabular-nums text-muted @[32rem]/page:table-cell">{{ c.usedBy ? plural(c.usedBy, "engagement") : "Not used yet" }}</td>
          <td class="hidden text-right text-xs text-muted @[52rem]/page:table-cell">{{ timeAgo(c.updatedAt) }}</td>
        </tr>
      </tbody>
    </table>
    <LoadFailed v-else-if="error" title="Couldn't load the checklists" :again="refresh" />
    <EmptyState
      v-else-if="!pending"
      icon="list-checks"
      :title="archived ? 'No archived checklists' : 'No checklists yet'"
      :description="archived ? 'Archived checklists are listed here. They can\'t be added to new engagements.' : canEdit ? 'Add your team\'s test cases, or paste them from a spreadsheet.' : 'Checklists are added by people who manage the library.'"
    >
      <Button v-if="canEdit && !archived" variant="primary" icon="plus" @click="startNew">New checklist</Button>
    </EmptyState>

    <Dialog v-model:open="creating" title="New checklist" size="md">
      <form class="flex flex-col gap-4" @submit.prevent="create">
        <TextField v-model="form.name" label="Name" placeholder="e.g. Cloud configuration review" autofocus required />
        <TextArea v-model="form.description" label="Description" :rows="2" placeholder="What it covers and when to use it" />
      </form>
      <template #footer>
        <Button variant="ghost" @click="creating = false">Cancel</Button>
        <Button variant="primary" :loading="busy" :disabled="!form.name.trim()" @click="create">Create and open</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
