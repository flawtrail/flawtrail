<script setup lang="ts">
import { COMMON_SYNONYMS } from "@flawtrail/core";

// Words that mean the same in search. They widen what a search finds and
// never change any text.

useHead({ title: "Search synonyms" });

interface Group {
  id: string;
  terms: string[];
}
const { can } = useMe();
const canEdit = computed(() => can("library.manage"));
const { data: groups, refresh } = mustLoad(await useFetch<Group[]>("/api/synonyms", { default: () => [] }));
const { load } = useWorkspace();
const reload = () => Promise.all([refresh(), load(true)]);

const query = ref("");
const list = computed(() => {
  const q = query.value.trim().toLowerCase();
  return groups.value.filter((g) => !q || g.terms.some((t) => t.includes(q)));
});
const taken = computed(() => new Set(groups.value.flatMap((g) => g.terms)));
const commonLeft = computed(() => COMMON_SYNONYMS.filter((g) => !g.some((t) => taken.value.has(t))).length);

const open = ref(false);
const editing = ref<Group | null>(null);
const text = ref("");
const terms = computed(() => [...new Set(text.value.split("\n").map((t) => t.trim().toLowerCase()).filter(Boolean))]);
function edit(g: Group | null) {
  if (!canEdit.value) return;
  editing.value = g;
  text.value = g?.terms.join("\n") ?? "";
  open.value = true;
}
const busy = ref(false);
async function save() {
  if (busy.value || terms.value.length < 2) return;
  busy.value = true;
  try {
    const g = editing.value;
    await api(g ? `/api/synonyms/${g.id}` : "/api/synonyms", { method: g ? "PUT" : "POST", body: { terms: terms.value } });
    open.value = false;
    await reload();
    toast.success(g ? "Group saved" : "Group added");
  } finally {
    busy.value = false;
  }
}
async function remove() {
  await api(`/api/synonyms/${editing.value!.id}`, { method: "DELETE" });
  open.value = false;
  await reload();
  toast.success("Group removed");
}
async function addCommon() {
  const r = await api<{ added: number }>("/api/synonyms/common", { method: "POST" });
  await reload();
  toast.success(`Added ${plural(r.added, "group")}`);
}
</script>

<template>
  <PageBody width="lg">
    <PageHeader title="Search synonyms" description="Searching for one term also finds the others in its group. Applies to findings and finding templates.">
      <Button v-if="canEdit && commonLeft && groups.length" variant="secondary" @click="addCommon">Add common terms</Button>
      <Button v-if="canEdit" variant="primary" icon="plus" @click="edit(null)">New group</Button>
    </PageHeader>

    <template v-if="groups.length">
      <TextField v-model="query" size="sm" icon="search" placeholder="Search terms" aria-label="Search terms" class="mb-4 w-full sm:w-80" />
      <ul class="divide-y divide-line border-y border-line">
        <li v-for="g in list" :key="g.id">
          <component
            :is="canEdit ? 'button' : 'div'"
            :type="canEdit ? 'button' : undefined"
            :class="['flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 py-2 text-left text-sm', canEdit ? '-mx-2 w-[calc(100%+1rem)] rounded-sm px-2 hover:bg-hover focus-visible:bg-hover' : 'w-full']"
            @click="edit(g)"
          >
            <template v-for="(t, i) in g.terms" :key="t">
              <span v-if="i" class="text-muted" aria-hidden="true">=</span>
              <span class="text-ink [overflow-wrap:anywhere]">{{ t }}</span>
            </template>
          </component>
        </li>
      </ul>
      <p v-if="!list.length" class="py-6 text-sm text-muted">No matches.</p>
    </template>
    <EmptyState
      v-else
      icon="replace-all"
      title="No synonyms yet"
      :description="canEdit ? 'Start with the usual security abbreviations, such as XSS and cross-site scripting, or add your own.' : 'They are added by people who manage the library.'"
      compact
    >
      <Button v-if="canEdit" variant="secondary" @click="addCommon">Add common terms</Button>
    </EmptyState>

    <Dialog v-model:open="open" :title="editing ? 'Edit group' : 'New group'" size="sm">
      <TextArea v-model="text" label="Terms with the same meaning" :rows="6" help="One per line, at least two." placeholder="xss&#10;cross-site scripting" autofocus />
      <template #footer>
        <Button v-if="editing" variant="ghost" icon="trash-2" class="mr-auto text-danger" @click="remove">Remove</Button>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button variant="primary" :disabled="terms.length < 2" :loading="busy" @click="save">{{ editing ? "Save" : "Add group" }}</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
