<script setup lang="ts">
import { isMac } from "@flawtrail/ui";
import { onKeyStroke, useEventListener } from "@vueuse/core";

// A checklist template as an editable table: reference, section, test and
// guidance per row. Rows can be reordered, removed, added with Enter, or
// pasted in bulk from a spreadsheet. Whoever can't change it gets a page to read.

interface Item {
  ref: string;
  section: string;
  title: string;
  guidance: string;
}
interface ChecklistDetail {
  id: string;
  name: string;
  description: string;
  archived: boolean;
  items: Item[];
  usedBy: number;
  updatedAt: string;
}
type Row = Item & { key: number };

const MAX_ITEMS = 300;
const route = useRoute();
const id = String(route.params.id);
const { data, error } = await useFetch<ChecklistDetail>(`/api/checklist-templates/${id}`);
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 404, statusMessage: error.value.statusMessage ?? "That checklist doesn't exist.", fatal: true });
useHead({ title: () => `${data.value?.name ?? "Checklist"} · Checklists` });

const { can } = useMe();
const canEdit = computed(() => can("library.manage"));

let seq = 0;
const toRows = (items: Item[]): Row[] => items.map((i) => ({ ...i, key: ++seq }));
const name = ref(data.value!.name);
const description = ref(data.value!.description);
const rows = ref<Row[]>(toRows(data.value!.items));
const clean = (r: Row[]): Item[] => r.map(({ ref, section, title, guidance }) => ({ ref: ref.trim(), section: section.trim(), title: title.trim(), guidance: guidance.trim() }));
const snapshot = () => JSON.stringify({ n: name.value.trim(), d: description.value.trim(), i: clean(rows.value) });
const base = ref(snapshot());
const dirty = computed(() => snapshot() !== base.value);

const sections = computed(() => [...new Set(rows.value.map((r) => r.section.trim()).filter(Boolean))]);
const sectionOptions = computed(() => [{ label: "All sections", value: "" }, ...sections.value.map((s) => ({ label: s, value: s }))]);
const filter = ref("");
const visible = computed(() => (filter.value ? rows.value.filter((r) => r.section.trim() === filter.value) : rows.value));
/** To read: each section once, in the order they come. */
const reading = computed(() => [...Map.groupBy(visible.value, (r) => r.section)].map(([section, items]) => ({ section, items })));
const untitled = computed(() => rows.value.filter((r) => !r.title.trim() && (r.ref.trim() || r.section.trim() || r.guidance.trim())).length);

// ── Editing rows ────────────────────────────────────────────────────
const table = ref<HTMLElement | null>(null);
function focusRow(key: number, col = "title") {
  void nextTick(() => table.value?.querySelector<HTMLInputElement>(`[data-row="${key}"] [data-col="${col}"]`)?.focus());
}
function addAfter(after?: Row) {
  if (rows.value.length >= MAX_ITEMS) return toast.error(`A checklist holds at most ${MAX_ITEMS} items.`);
  const at = after ? rows.value.indexOf(after) + 1 : rows.value.length;
  const prev = after ?? rows.value[rows.value.length - 1];
  const row: Row = { ref: "", section: filter.value || prev?.section || "", title: "", guidance: "", key: ++seq };
  rows.value.splice(at, 0, row);
  focusRow(row.key);
}
function remove(r: Row) {
  const i = rows.value.indexOf(r);
  rows.value.splice(i, 1);
  const next = rows.value[i] ?? rows.value[i - 1];
  if (next) focusRow(next.key);
}
function move(r: Row, dir: -1 | 1) {
  const i = rows.value.indexOf(r);
  const j = i + dir;
  if (j < 0 || j >= rows.value.length) return;
  const list = [...rows.value];
  [list[i], list[j]] = [list[j]!, list[i]!];
  rows.value = list;
}
function onTitleKey(e: KeyboardEvent, r: Row) {
  if (e.key === "Enter") {
    e.preventDefault();
    addAfter(r);
  } else if (e.key === "Backspace" && !r.title && !r.ref && !r.guidance && rows.value.length > 1) {
    e.preventDefault();
    remove(r);
  } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
    e.preventDefault();
    move(r, e.key === "ArrowUp" ? -1 : 1);
    focusRow(r.key);
  }
}
const expanded = ref(new Set<number>());
function toggleGuidance(r: Row) {
  const s = new Set(expanded.value);
  if (s.has(r.key)) s.delete(r.key);
  else s.add(r.key);
  expanded.value = s;
  if (s.has(r.key)) focusRow(r.key, "guidance");
}

// ── Paste from a spreadsheet ────────────────────────────────────────
const importing = ref(false);
const pasted = ref("");
const importMode = ref<"append" | "replace">("append");
/** One row per line, columns split by tabs: title; ref, title; ref, section, title; or ref, section, title, guidance. */
const parsed = computed<Item[]>(() =>
  pasted.value
    .split(/\r?\n/)
    .map((line) => line.split("\t").map((c) => c.trim()))
    .filter((cols) => cols.some(Boolean))
    .map((c) => {
      if (c.length === 1) return { ref: "", section: "", title: c[0]!, guidance: "" };
      if (c.length === 2) return { ref: c[0]!, section: "", title: c[1]!, guidance: "" };
      return { ref: c[0]!, section: c[1]!, title: c[2]!, guidance: c.slice(3).join(" ").trim() };
    })
    .filter((i) => i.title),
);
const importTotal = computed(() => (importMode.value === "replace" ? 0 : rows.value.filter((r) => r.title.trim()).length) + parsed.value.length);
function startImport() {
  pasted.value = "";
  importMode.value = rows.value.some((r) => r.title.trim()) ? "append" : "replace";
  importing.value = true;
}
function doImport() {
  const added = toRows(parsed.value.map((i) => ({ ref: i.ref.slice(0, 40), section: i.section.slice(0, 80), title: i.title.slice(0, 300), guidance: i.guidance.slice(0, 2000) })));
  rows.value = importMode.value === "replace" ? added : [...rows.value.filter((r) => r.title.trim() || r.ref.trim()), ...added];
  importing.value = false;
  toast.success(`Added ${plural(added.length, "item")}`, { description: "Save to keep them." });
}

// ── Save ────────────────────────────────────────────────────────────
const saving = ref(false);
async function save(): Promise<boolean> {
  if (!canEdit.value || !dirty.value || saving.value) return false;
  if (!name.value.trim()) {
    toast.error("Give the checklist a name");
    return false;
  }
  if (untitled.value) {
    toast.error(`${plural(untitled.value, "item")} without a test`, { description: "Every item needs a test. Write one or remove the row." });
    return false;
  }
  if (rows.value.length > MAX_ITEMS) {
    toast.error(`A checklist holds at most ${MAX_ITEMS} items.`);
    return false;
  }
  saving.value = true;
  try {
    const items = clean(rows.value).filter((i) => i.title);
    const r = await api<ChecklistDetail>(`/api/checklist-templates/${id}`, { method: "PATCH", body: { name: name.value.trim(), description: description.value.trim(), items } });
    data.value = r;
    name.value = r.name;
    description.value = r.description;
    rows.value = toRows(r.items);
    base.value = snapshot();
    toast.success("Checklist saved", { description: r.usedBy ? "Engagements that already use it keep their own copy." : undefined });
    return true;
  } finally {
    saving.value = false;
  }
}
onKeyStroke((e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s", (e) => {
  e.preventDefault();
  void save();
});

const leaving = ref<((go: boolean) => void) | null>(null);
onBeforeRouteLeave(() => (dirty.value && canEdit.value ? new Promise<boolean>((resolve) => (leaving.value = resolve)) : true));
function settleLeave(choice: "save" | "discard" | "stay") {
  const resolve = leaving.value;
  leaving.value = null;
  if (!resolve) return;
  if (choice === "stay") return resolve(false);
  if (choice === "discard") return resolve(true);
  void save().then(resolve);
}
const leaveOpen = computed({ get: () => !!leaving.value, set: (v) => !v && settleLeave("stay") });
useEventListener(import.meta.client ? window : null, "beforeunload", (e: BeforeUnloadEvent) => {
  if (dirty.value) e.preventDefault();
});

// ── Archive and delete ──────────────────────────────────────────────
async function setArchived(archived: boolean) {
  const r = await api<ChecklistDetail>(`/api/checklist-templates/${id}`, { method: "PATCH", body: { archived } });
  data.value = { ...data.value!, archived: r.archived, updatedAt: r.updatedAt };
  toast.success(archived ? "Checklist archived" : "Checklist restored", { description: archived ? "It can't be added to new engagements. Existing copies are kept." : undefined });
}
const confirmDelete = ref(false);
async function removeForGood() {
  await api(`/api/checklist-templates/${id}?hard=1`, { method: "DELETE" });
  confirmDelete.value = false;
  base.value = snapshot();
  toast.success(`Deleted ${data.value!.name}`);
  await navigateTo("/library/checklists");
}
const menu = computed(() => [
  { label: "Paste items", icon: "clipboard-paste", onSelect: startImport },
  data.value!.archived
    ? { label: "Restore", icon: "archive-restore", onSelect: () => setArchived(false) }
    : { label: "Archive", icon: "archive", description: "Can't be added to new engagements", onSelect: () => setArchived(true) },
  { separator: true as const },
  {
    label: "Delete permanently",
    icon: "trash-2",
    danger: true,
    disabled: data.value!.usedBy > 0,
    description: data.value!.usedBy ? "Used by engagements. Archive it instead" : undefined,
    onSelect: () => (confirmDelete.value = true),
  },
]);
const cell =
  "min-h-8 w-full min-w-0 rounded-xs bg-transparent px-2 text-sm text-ink outline-none placeholder:text-faint hover:bg-hover focus:bg-panel focus:ring-1 focus:ring-accent";
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="flex min-h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 max-sm:flex-wrap max-sm:gap-y-1 max-sm:py-1.5">
      <LinkButton variant="ghost" size="sm" icon="chevron-left" to="/library/checklists">Checklists</LinkButton>
      <template v-if="canEdit">
        <span class="hidden text-faint sm:inline" aria-hidden="true">/</span>
        <h1 class="min-w-0 truncate text-sm font-medium text-ink max-sm:sr-only">{{ data!.name }}</h1>
      </template>
      <Badge v-if="data!.archived" tone="muted">Archived</Badge>
      <span v-if="canEdit" role="status" class="ml-1 flex items-center gap-1.5 text-xs text-muted max-sm:order-last max-sm:ml-3 max-sm:w-full max-sm:pb-1">
        <template v-if="saving"><Spinner :size="11" />Saving</template>
        <template v-else-if="dirty"><span class="size-1.5 rounded-full bg-warning" />Unsaved changes</template>
        <template v-else>Saved {{ timeAgo(data!.updatedAt) }}</template>
      </span>
      <div v-if="canEdit" class="ml-auto flex items-center gap-1 max-sm:[&_button]:min-h-9 max-sm:[&_button]:min-w-9">
        <Button variant="ghost" size="sm" icon="clipboard-paste" class="max-sm:hidden" @click="startImport">Paste items</Button>
        <Menu :items="menu" placement="bottom-end">
          <Button variant="ghost" size="sm" square icon="ellipsis" aria-label="Checklist actions" />
        </Menu>
        <Tooltip :content="`Save (${isMac ? '⌘' : 'Ctrl'} S)`">
          <Button variant="primary" size="sm" :disabled="!dirty" :loading="saving" @click="save">Save</Button>
        </Tooltip>
      </div>
    </header>

    <div v-if="!canEdit" class="sk-scroll min-h-0 flex-1 overflow-y-auto">
      <article class="mx-auto max-w-4xl px-4 pb-20 pt-6 sm:px-8 sm:pt-9">
        <h1 class="text-[1.375rem] font-semibold leading-tight tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">{{ data!.name }}</h1>
        <p v-if="data!.description" class="mt-2 max-w-2xl text-sm leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{{ data!.description }}</p>
        <div class="mt-3 flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          <span>{{ plural(rows.length, "item") }}</span>
          <span>Changed {{ timeAgo(data!.updatedAt) }}</span>
          <Select v-if="sections.length > 1" v-model="filter" size="xs" variant="quiet" class="ml-auto" aria-label="Show section" :options="sectionOptions" />
        </div>
        <EmptyState v-if="!rows.length" icon="list-checks" title="No items yet" description="This checklist is empty." compact />
        <section v-for="g in reading" :key="g.section" class="mt-7" :aria-label="g.section || 'Items'">
          <h2 v-if="g.section" class="border-b border-line pb-2 text-sm font-semibold text-ink">{{ g.section }}</h2>
          <ul class="divide-y divide-line">
            <li v-for="r in g.items" :key="r.key" class="grid gap-x-5 gap-y-0.5 py-3 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
              <span class="font-mono text-xs leading-5 text-muted [overflow-wrap:anywhere]">{{ r.ref }}</span>
              <div class="min-w-0">
                <p class="text-sm leading-5 text-ink [overflow-wrap:anywhere]">{{ r.title }}</p>
                <p v-if="r.guidance" class="mt-1 max-w-2xl whitespace-pre-line text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{{ r.guidance }}</p>
              </div>
            </li>
          </ul>
        </section>
      </article>
    </div>
    <div v-else class="sk-scroll min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-[80rem] px-4 pb-20 pt-5 sm:px-8 sm:pt-7 lg:px-10">
        <div class="mb-6 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <TextField v-model="name" label="Name" :error="name.trim() ? null : 'Give the checklist a name.'" />
          <TextField v-model="description" label="Description" placeholder="What it covers and when to use it" />
        </div>

        <div class="mb-2 flex flex-wrap items-center gap-2">
          <h2 class="text-sm font-semibold text-ink">Items</h2>
          <span class="text-xs tabular-nums text-muted">{{ rows.length }} of at most {{ MAX_ITEMS }}</span>
          <span v-if="data!.usedBy" class="text-xs text-muted">{{ data!.usedBy === 1 ? "Used by 1 engagement, which has its own copy." : `${data!.usedBy} engagements, which have their own copies.` }}</span>
          <Select
            v-if="sections.length > 1"
            v-model="filter"
            size="xs"
            variant="quiet"
            class="ml-auto"
            aria-label="Show section"
            :options="sectionOptions"
          />
        </div>

        <div ref="table" class="@container">
          <table v-if="rows.length" aria-label="Items" class="sk-table table-fixed checklist-rows @[44rem]:[&_th]:sticky @[44rem]:[&_th]:top-0 @[44rem]:[&_th]:z-10">
            <thead>
              <tr>
                <th class="w-28">Ref</th>
                <th class="w-44">Section</th>
                <th>Test</th>
                <th class="w-[7.25rem]"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody class="sk-below-heading">
              <template v-for="r in visible" :key="r.key">
                <tr :data-row="r.key" class="group scroll-mt-11 hover:bg-hover/50 focus-within:bg-panel">
                  <td class="!px-1 @[44rem]:py-1.5"><span class="mobile-label">Ref</span><input v-model="r.ref" data-col="ref" maxlength="40" :class="[cell, 'font-mono text-xs']" placeholder="WSTG-…" :aria-label="`Reference for ${r.title || 'new item'}`" /></td>
                  <td class="!px-1 @[44rem]:py-1.5"><span class="mobile-label">Section</span><input v-model="r.section" data-col="section" maxlength="80" :class="cell" placeholder="Section" list="checklist-sections" class="sk-nolist-arrow" :aria-label="`Section for ${r.title || 'new item'}`" /></td>
                  <td class="!px-1 @[44rem]:py-1.5">
                    <span class="mobile-label">Test</span>
                    <textarea
                      v-model="r.title"
                      rows="1"
                      data-col="title"
                      maxlength="300"
                      :class="[cell, 'field-sizing-content resize-none py-1.5 align-middle', !r.title.trim() && (r.ref.trim() || r.section.trim()) && 'ring-1 ring-danger/50']"
                      placeholder="What to test"
                      aria-label="Test"
                      @keydown="onTitleKey($event, r)"
                    />
                  </td>
                  <td class="!px-1 text-right whitespace-nowrap">
                    <Tooltip :content="r.guidance ? 'Edit guidance' : 'Add guidance'">
                      <Button size="xs" variant="ghost" square :icon="r.guidance ? 'message-square-text' : 'message-square-plus'" :aria-label="r.guidance ? 'Edit guidance' : 'Add guidance'" :aria-expanded="expanded.has(r.key)" :class="r.guidance ? 'text-accent' : 'opacity-60 group-hover:opacity-100'" @click="toggleGuidance(r)" />
                    </Tooltip>
                    <Button size="xs" variant="ghost" square icon="arrow-up" aria-label="Move up" class="opacity-60 group-hover:opacity-100" :disabled="rows.indexOf(r) === 0" @click="move(r, -1)" />
                    <Button size="xs" variant="ghost" square icon="arrow-down" aria-label="Move down" class="opacity-60 group-hover:opacity-100" :disabled="rows.indexOf(r) === rows.length - 1" @click="move(r, 1)" />
                    <Button size="xs" variant="ghost" square icon="x" aria-label="Remove item" class="opacity-60 group-hover:opacity-100" @click="remove(r)" />
                  </td>
                </tr>
                <tr v-if="expanded.has(r.key)" :key="`g${r.key}`">
                  <td />
                  <td colspan="3" class="!h-auto !px-1 pb-2">
                    <textarea
                      v-model="r.guidance"
                      data-col="guidance"
                      rows="2"
                      maxlength="2000"
                      class="field-sizing-content min-h-14 w-full resize-none rounded-xs bg-sunken px-2 py-1.5 text-xs leading-relaxed text-ink-2 outline-none placeholder:text-faint focus:ring-1 focus:ring-accent"
                      placeholder="How to test it, which tools to use and what counts as a pass"
                      aria-label="Guidance"
                    />
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
          <datalist id="checklist-sections">
            <option v-for="s in sections" :key="s" :value="s" />
          </datalist>
        </div>

        <div class="mt-2 flex items-center gap-2">
          <Button size="sm" variant="ghost" icon="plus" :disabled="rows.length >= MAX_ITEMS" @click="addAfter()">Add item</Button>
          <span class="hidden text-xs text-muted md:inline">Enter adds a row below, Alt ↑ ↓ moves it, Backspace in an empty row removes it.</span>
        </div>
        <EmptyState v-if="!rows.length" icon="list-checks" title="No items yet" description="Add test cases one by one, or paste them from a spreadsheet." compact>
          <Button variant="secondary" icon="clipboard-paste" @click="startImport">Paste items</Button>
        </EmptyState>
      </div>
    </div>

    <Dialog v-model:open="importing" title="Paste items" size="lg">
      <div class="flex flex-col gap-4">
        <p class="text-sm text-ink-2">Copy rows from a spreadsheet and paste them here, one item per line. Columns are read in this order: reference, section, test, guidance. A line with one column is just the test; two columns are reference and test.</p>
        <TextArea v-model="pasted" aria-label="Items" :rows="10" mono autofocus placeholder="WSTG-ATHN-01&#9;Authentication&#9;Credentials sent over an encrypted channel" />
        <div class="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            v-model="importMode"
            size="xs"
            aria-label="What to do with the pasted items"
            :options="[
              { label: 'Add to the list', value: 'append' },
              { label: 'Replace the list', value: 'replace' },
            ]"
          />
          <p class="text-xs text-muted">
            {{ parsed.length ? `${plural(parsed.length, "item")} found` : "Nothing to add yet" }}<template v-if="importTotal > MAX_ITEMS">. That makes {{ importTotal }}, over the limit of {{ MAX_ITEMS }}.</template>
          </p>
        </div>
        <table v-if="parsed.length" aria-label="Pasted items" class="sk-table">
          <thead>
            <tr>
              <th class="w-28">Ref</th>
              <th class="w-40">Section</th>
              <th>Test</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(p, i) in parsed.slice(0, 5)" :key="i">
              <td class="font-mono text-xs whitespace-nowrap text-ink-2">{{ p.ref }}</td>
              <td class="text-ink-2">{{ p.section }}</td>
              <td class="truncate text-ink">{{ p.title }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="parsed.length > 5" class="-mt-2 text-xs text-muted">and {{ parsed.length - 5 }} more</p>
      </div>
      <template #footer>
        <Button variant="ghost" @click="importing = false">Cancel</Button>
        <Button variant="primary" :disabled="!parsed.length || importTotal > MAX_ITEMS" @click="doImport">{{ importMode === "replace" ? "Replace items" : "Add items" }}</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="leaveOpen" title="Save your changes?" size="sm">
      <p class="text-sm text-ink-2">This checklist has changes that aren't saved.</p>
      <template #footer>
        <Button variant="ghost" class="mr-auto" @click="settleLeave('discard')">Discard</Button>
        <Button variant="ghost" @click="settleLeave('stay')">Keep editing</Button>
        <Button variant="primary" @click="settleLeave('save')">Save and leave</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="confirmDelete" title="Delete checklist" size="sm">
      <p class="text-sm text-ink-2">Delete “{{ data!.name }}” permanently? It isn't used by any engagements.</p>
      <template #footer>
        <Button variant="ghost" @click="confirmDelete = false">Cancel</Button>
        <Button variant="danger" @click="removeForGood">Delete</Button>
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
.mobile-label { display: none; }
@container (width < 44rem) {
  .checklist-rows, .checklist-rows tbody { display: block; }
  .checklist-rows thead { display: none; }
  .checklist-rows tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
    gap: 0.625rem 0.25rem;
    border: 1px solid var(--sk-line);
    border-radius: var(--sk-radius-lg);
    background: var(--sk-panel);
    padding: 0.875rem 0.625rem 0.5rem;
    margin-top: 0.75rem;
  }
  .checklist-rows td { display: block; min-width: 0; height: auto; border: none; }
  .checklist-rows td:nth-child(n+3), .checklist-rows td[colspan] { grid-column: 1 / -1; }
  .checklist-rows td:empty { display: none; }
  .checklist-rows .mobile-label { display: block; font-size: 0.75rem; margin-bottom: 0.25rem; color: var(--sk-muted); }
  .checklist-rows input, .checklist-rows textarea {
    min-height: 2.375rem;
    height: auto;
    font-size: 1rem;
    border: 1px solid var(--sk-line);
    border-radius: var(--sk-radius-md);
  }
  .checklist-rows input { padding-block: 0.25rem; }
  .checklist-rows td:last-child :deep(button) { width: 2.5rem; height: 2.5rem; opacity: 1; }
  .checklist-rows td:last-child :deep(button:disabled) { opacity: 0.4; }
}
.sk-nolist-arrow::-webkit-calendar-picker-indicator {
  display: none !important;
}
</style>
