<script setup lang="ts">
import type { DocNode } from "@flawtrail/core";

// Snippets: reusable passages (methodology, scope disclaimers, standard
// advice). Inserting one copies it into the finding or report, so editing a
// snippet never changes text that already used it.

useHead({ title: "Snippets" });

interface Snippet {
  id: string;
  name: string;
  description: string;
  tags: string[];
  content: DocNode;
  author: string;
  updatedAt: string;
}
const { can } = useMe();
const canEdit = computed(() => can("library.manage"));
const { load } = useWorkspace();
const [found] = await Promise.all([useFetch<Snippet[]>("/api/snippets", { default: () => [] }), load()]);
const { data: snippets, refresh } = mustLoad(found);
const route = useRoute();
const router = useRouter();
const selectedId = ref<string | null>(typeof route.query.s === "string" ? route.query.s : null);
watch(selectedId, (s) => router.replace({ query: s ? { s } : {} }));
const query = ref("");
const list = computed(() => {
  const q = query.value.trim().toLowerCase();
  return snippets.value.filter((s) => !q || s.name.toLowerCase().includes(q) || s.tags.some((t) => t.toLowerCase().includes(q)) || s.description.toLowerCase().includes(q));
});
const selected = computed(() => snippets.value.find((s) => s.id === selectedId.value) ?? null);
const form = reactive({ name: "", description: "", tags: "" });
watch(selected, (s) => s && Object.assign(form, { name: s.name, description: s.description, tags: s.tags.join(", ") }), { immediate: true });

// Edits are queued per snippet and written when typing pauses, when you
// switch snippet and when you leave, so nothing lands on the wrong one.
const state = ref<"saved" | "saving">("saved");
const pending = new Map<string, Record<string, unknown>>();
let timer: ReturnType<typeof setTimeout> | null = null;
function queue(id: string, body: Record<string, unknown>) {
  pending.set(id, { ...pending.get(id), ...body });
  state.value = "saving";
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flush(), 700);
}
async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  const jobs = [...pending];
  pending.clear();
  if (!jobs.length) return;
  try {
    await Promise.all(
      jobs.map(async ([id, body]) => {
        const row = await api<Snippet>(`/api/snippets/${id}`, { method: "PATCH", body });
        const s = snippets.value.find((x) => x.id === id);
        if (s) Object.assign(s, { name: row.name, description: row.description, tags: row.tags, content: row.content, updatedAt: row.updatedAt });
      }),
    );
    triggerRef(snippets);
    await load(true);
  } finally {
    if (!pending.size) state.value = "saved";
  }
}
function queueMeta() {
  if (!selected.value) return;
  const tags = form.tags.split(",").map((t) => t.trim()).filter(Boolean);
  queue(selected.value.id, { name: form.name.trim() || selected.value.name, description: form.description, tags });
}
// The editor gets the content once per selection; later saves don't feed back into it.
const editorContent = shallowRef<DocNode | null>(selected.value?.content ?? null);
let skipFirst = true;
watch(selectedId, () => {
  void flush();
  skipFirst = true;
  editorContent.value = selected.value?.content ?? null;
});
function onContent(d: DocNode) {
  if (skipFirst) {
    skipFirst = false;
    return;
  }
  if (selected.value) queue(selected.value.id, { content: d });
}
onBeforeRouteLeave(() => flush());
onBeforeUnmount(() => void flush());

async function create() {
  const s = await api<Snippet>("/api/snippets", { method: "POST", body: { name: "New snippet" } });
  await refresh();
  selectedId.value = s.id;
  await load(true);
}
async function remove() {
  const s = selected.value!;
  await api(`/api/snippets/${s.id}`, { method: "DELETE" });
  selectedId.value = null;
  await Promise.all([refresh(), load(true)]);
  toast.success(`Deleted ${s.name}`, { description: "Findings and reports that used it keep their copy." });
}
const confirmDelete = ref(false);
</script>

<template>
  <div class="flex h-full min-h-0">
    <section :class="['flex w-full shrink-0 flex-col border-r border-line md:w-64 lg:w-80', selected && 'max-md:hidden']">
      <div class="flex items-center justify-between gap-2 px-5 pb-3 pt-7">
        <h1 class="text-[1.375rem] font-semibold tracking-[-0.015em] text-ink">Snippets</h1>
        <Button v-if="canEdit" size="sm" variant="secondary" icon="plus" @click="create">New</Button>
      </div>
      <div class="px-5 pb-3">
        <TextField v-model="query" size="sm" icon="search" aria-label="Search snippets" placeholder="Search snippets" />
      </div>
      <ul class="sk-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-6">
        <li v-for="s in list" :key="s.id">
          <button
            type="button"
            :class="['w-full rounded-sm px-3 py-2.5 text-left transition-colors', s.id === selectedId ? 'bg-active' : 'hover:bg-hover']"
            @click="selectedId = s.id"
          >
            <p class="truncate text-sm font-medium text-ink">{{ s.name }}</p>
            <p class="truncate text-xs text-muted">{{ s.description || "No description" }}</p>
            <p v-if="s.tags.length" class="mt-1 flex flex-wrap gap-1">
              <Tag v-for="t in s.tags" :key="t">{{ t }}</Tag>
            </p>
          </button>
        </li>
        <li v-if="!list.length" class="px-3 py-6 text-sm text-muted">{{ query ? "No matches." : "No snippets yet." }}</li>
      </ul>
    </section>

    <section v-if="selected" :key="selected.id" class="sk-scroll min-w-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-[860px] px-4 py-5 lg:px-10 lg:py-7">
        <div class="mb-5 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" icon="chevron-left" class="md:hidden" @click="selectedId = null">Snippets</Button>
          <span class="flex items-center gap-1.5 text-xs text-muted max-md:order-last max-md:w-full">
            <template v-if="state === 'saving'"><Spinner :size="11" />Saving</template>
            <template v-else>Updated {{ timeAgo(selected.updatedAt) }}{{ selected.author ? ` by ${selected.author}` : "" }}</template>
          </span>
          <Button v-if="canEdit" size="sm" variant="ghost" icon="trash-2" class="ml-auto" @click="confirmDelete = true">Delete</Button>
        </div>
        <div v-if="canEdit" class="mb-6 grid gap-3 sm:grid-cols-2">
          <TextField v-model="form.name" label="Name" size="sm" @update:model-value="queueMeta" />
          <TextField v-model="form.tags" label="Tags" size="sm" placeholder="methodology, disclaimer" @update:model-value="queueMeta" />
          <TextField v-model="form.description" label="Description" size="sm" class="sm:col-span-2" placeholder="When to use it" @update:model-value="queueMeta" />
        </div>
        <h2 v-else class="mb-4 text-xl font-semibold text-ink">{{ selected.name }}</h2>
        <p class="mb-3 text-xs text-muted">In a finding or a report section, type / and choose Snippet, or press {{ "{" + "{" }} and search for it.</p>
        <div class="overflow-hidden rounded-sm border border-line">
          <LocalEditor v-if="canEdit && editorContent" :content="editorContent" :numbered="false" compact placeholder="Write the text to reuse" @update="onContent" />
          <ContinuousPreview v-else :doc="selected.content" />
        </div>
      </div>
    </section>
    <div v-else class="hidden flex-1 md:grid md:place-items-center">
      <EmptyState icon="text-quote" title="Choose a snippet" :description="canEdit ? 'Or create one for text your team reuses, such as methodology, scope disclaimers or standard remediation advice.' : 'Snippets are texts your team reuses in findings and reports.'" compact />
    </div>

    <Dialog v-model:open="confirmDelete" title="Delete snippet" size="sm">
      <p class="text-sm text-ink-2">Delete “{{ selected?.name }}”? Findings and reports that already used it keep their copy.</p>
      <template #footer>
        <Button variant="ghost" @click="confirmDelete = false">Cancel</Button>
        <Button variant="danger" @click="remove().then(() => (confirmDelete = false))">Delete</Button>
      </template>
    </Dialog>
  </div>
</template>
