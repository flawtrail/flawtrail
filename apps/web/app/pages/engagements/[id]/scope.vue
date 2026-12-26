<script setup lang="ts">
import { SCOPE_KINDS, SCOPE_KIND_META, type ScopeKind } from "@flawtrail/core";
import { Button, Dialog, EmptyState, Icon, Menu, Segmented, Select, TextArea, TextField, type MenuEntry } from "@flawtrail/ui";

// What the team may test, and what it must leave alone. The lead edits the
// list as a table and saves it whole; everyone else reads it.

const { engagement: e, refresh } = useEngagement();
const { data: ws, load } = useWorkspace();
const canEdit = computed(() => e.value.access.canManage);
useHead({ title: () => `Scope: ${e.value.code}` });
if (canEdit.value) await load();

interface Row { key: string; kind: ScopeKind; value: string; notes: string; inScope: boolean; systemId: string }
let seq = 0;
const toRows = () => e.value.scope.map((s) => ({ key: `r${seq++}`, kind: s.kind as ScopeKind, value: s.value, notes: s.notes, inScope: s.inScope, systemId: s.system?.id ?? "none" }));
const rows = ref<Row[]>(toRows());
const snapshot = (r: Row[]) => JSON.stringify(r.map(({ key: _k, ...x }) => x));
const saved = ref(snapshot(rows.value));
/** The rows as the server had them, so that it notices when somebody else saved others. */
const known = ref(e.value.scope.map((s) => s.id));
const dirty = computed(() => snapshot(rows.value) !== saved.value);
watch(
  () => e.value.scope,
  () => {
    if (dirty.value) return;
    rows.value = toRows();
    saved.value = snapshot(rows.value);
    known.value = e.value.scope.map((s) => s.id);
  },
);

const inRows = computed(() => rows.value.filter((r) => r.inScope));
const outRows = computed(() => rows.value.filter((r) => !r.inScope));
const kindOptions = SCOPE_KINDS.map((k) => ({ value: k, label: SCOPE_KIND_META[k].label, icon: SCOPE_KIND_META[k].icon }));
/** What can be tested here: systems of whoever the engagement is for. */
const choice = computed(() => ws.value?.systems.filter((s) => s.customerId === (e.value.customer?.id ?? null)) ?? e.value.systems);
const systemOptions = computed(() => [{ value: "none", label: "No system" }, ...choice.value.map((s) => ({ value: s.id, label: `${s.key}  ${s.name}` }))]);
const systemKey = (id: string) => (ws.value?.systems ?? e.value.systems).find((s) => s.id === id)?.key;

// ── Editing ──
const showErrors = ref(false);
function add(inScope: boolean) {
  const last = [...rows.value].reverse().find((r) => r.inScope === inScope);
  const row: Row = { key: `r${seq++}`, kind: last?.kind ?? "url", value: "", notes: "", inScope, systemId: last?.systemId ?? (e.value.systems.length === 1 ? e.value.systems[0]!.id : "none") };
  rows.value.push(row);
  nextTick(() => document.querySelector<HTMLInputElement>(`[data-scope-row="${row.key}"] input`)?.focus());
}
function remove(r: Row) {
  rows.value = rows.value.filter((x) => x !== r);
}
function move(r: Row, d: number) {
  const same = rows.value.filter((x) => x.inScope === r.inScope);
  const i = same.indexOf(r);
  const other = same[i + d];
  if (!other) return;
  const a = rows.value.indexOf(r), b = rows.value.indexOf(other);
  rows.value.splice(a, 1, other);
  rows.value.splice(b, 1, r);
}
function rowMenu(r: Row, list: Row[]): MenuEntry[] {
  const i = list.indexOf(r);
  return [
    { label: "Move up", icon: "arrow-up", disabled: i === 0, onSelect: () => move(r, -1) },
    { label: "Move down", icon: "arrow-down", disabled: i === list.length - 1, onSelect: () => move(r, 1) },
    { label: r.inScope ? "Move out of scope" : "Move into scope", icon: "arrow-left-right", onSelect: () => (r.inScope = !r.inScope) },
    { separator: true },
    { label: "Remove", icon: "trash-2", danger: true, onSelect: () => remove(r) },
  ];
}
function discard() {
  rows.value = toRows();
  saved.value = snapshot(rows.value);
  known.value = e.value.scope.map((s) => s.id);
  showErrors.value = false;
}

const saving = ref(false);
async function save() {
  const blank = rows.value.filter((r) => !r.value.trim());
  if (blank.length) {
    showErrors.value = true;
    toast.error(blank.length === 1 ? "One target is empty" : `${blank.length} targets are empty`, { description: "Fill them in or remove them, then save." });
    return;
  }
  saving.value = true;
  try {
    const ordered = [...inRows.value, ...outRows.value];
    const r = await api<{ known: string[] }>(`/api/engagements/${e.value.id}/scope`, {
      method: "PUT",
      body: { items: ordered.map((r) => ({ kind: r.kind, value: r.value.trim(), notes: r.notes.trim(), inScope: r.inScope, systemId: r.systemId === "none" ? null : r.systemId })), known: known.value },
    });
    known.value = r.known;
    saved.value = snapshot(rows.value);
    showErrors.value = false;
    toast.success("Scope saved");
    await refresh();
  } finally {
    saving.value = false;
  }
}

// ── Paste several targets at once ──
const bulkOpen = ref(false);
const bulk = reactive({ text: "", kind: "url" as ScopeKind, inScope: "in" as "in" | "out", systemId: "none" });
function openBulk() {
  Object.assign(bulk, { text: "", kind: "url", inScope: "in", systemId: e.value.systems.length === 1 ? e.value.systems[0]!.id : "none" });
  bulkOpen.value = true;
}
const bulkLines = computed(() => [...new Set(bulk.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))]);
function guessKind(v: string): ScopeKind {
  if (/^https?:\/\//i.test(v)) return "url";
  if (/^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/.test(v) || /^\d{1,3}(\.\d{1,3}){3}\s*-\s*\d/.test(v)) return v.includes("/") || v.includes("-") ? "ip_range" : "host";
  if (/^\*\./.test(v)) return "domain";
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v)) return "host";
  return bulk.kind;
}
function addBulk() {
  for (const v of bulkLines.value) rows.value.push({ key: `r${seq++}`, kind: guessKind(v), value: v, notes: "", inScope: bulk.inScope === "in", systemId: bulk.systemId });
  bulkOpen.value = false;
}

// ── Systems under test (saved at once) ──
const systemIds = ref(e.value.systems.map((s) => s.id));
watch(
  () => e.value.systems.map((s) => s.id).join(),
  () => (systemIds.value = e.value.systems.map((s) => s.id)),
);
watch(systemIds, async (ids, old) => {
  if (ids.join() === e.value.systems.map((s) => s.id).join()) return;
  try {
    await api(`/api/engagements/${e.value.id}/systems`, { method: "PUT", body: { systemIds: ids } });
    toast.success(ids.length > old.length ? "System added" : "System removed");
    await refresh();
  } catch {
    systemIds.value = old;
  }
});

onBeforeRouteLeave((to) => {
  if (!dirty.value) return true;
  toast.warning("Your scope changes aren't saved", {
    description: "Save them, or leave and lose them.",
    action: { label: "Leave anyway", onClick: () => (discard(), navigateTo(to.fullPath)) },
  });
  return false;
});
</script>

<template>
  <PageBody width="xl">
    <section class="mb-10" aria-labelledby="scope-systems">
      <h2 id="scope-systems" class="text-sm font-semibold text-ink">Systems under test</h2>
      <p class="mb-3 mt-0.5 text-sm text-muted">Findings attach to these systems, and their owners get them when the report is delivered.</p>
      <EngSystemPicker v-if="canEdit" v-model="systemIds" :systems="choice" />
      <ul v-else-if="e.systems.length" class="flex flex-wrap gap-2">
        <li v-for="s in e.systems" :key="s.id" class="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-sm">
          <span class="font-mono text-[0.75rem] font-medium text-ink-2">{{ s.key }}</span>{{ s.name }}
        </li>
      </ul>
      <p v-else class="text-sm text-faint">None yet.</p>
    </section>

    <div class="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 class="text-sm font-semibold text-ink">Targets</h2>
        <p class="mt-0.5 text-sm text-muted">{{ canEdit ? "What the team may test, and what it must leave alone. Targets show in the report's scope section." : "What the team may test, and what it must leave alone." }}</p>
      </div>
      <Button v-if="canEdit" variant="secondary" size="sm" icon="list-plus" @click="openBulk">Paste a list</Button>
    </div>

    <EmptyState v-if="!rows.length" icon="crosshair" title="Nothing in scope yet" :description="canEdit ? 'Add the URLs, hosts, ranges and apps the team may test. Paste a list to add many at once.' : 'The engagement lead hasn\'t set the scope yet.'" compact>
      <template v-if="canEdit">
        <Button variant="primary" icon="plus" @click="add(true)">Add a target</Button>
        <Button variant="secondary" icon="list-plus" @click="openBulk">Paste a list</Button>
      </template>
    </EmptyState>

    <template v-else>
      <template v-for="section in [{ inScope: true, list: inRows, title: 'In scope', icon: 'circle-check', tone: 'text-success' }, { inScope: false, list: outRows, title: 'Out of scope', icon: 'circle-slash', tone: 'text-danger' }]" :key="section.title">
        <section v-if="section.list.length || canEdit" class="mb-8" :aria-label="section.title">
          <h3 class="mb-1 flex items-center gap-2 text-sm font-medium text-ink">
            <Icon :name="section.icon" :size="15" :class="section.tone" />{{ section.title }}
            <span class="text-xs tabular-nums text-faint">{{ section.list.length }}</span>
          </h3>
          <p v-if="!section.inScope" class="mb-2 text-xs text-muted">Don't touch these, even when they're reachable from the targets above.</p>

          <div class="@container">
            <table v-if="section.list.length" class="sk-table scope-rows">
              <thead>
                <tr>
                  <th class="w-40">Kind</th>
                  <th>Target</th>
                  <th class="hidden md:table-cell">Notes</th>
                  <th class="hidden w-44 sm:table-cell">System</th>
                  <th v-if="canEdit" class="w-10"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in section.list" :key="r.key" :data-scope-row="r.key">
                  <template v-if="canEdit">
                    <td class="py-1.5"><Select v-model="r.kind" :options="kindOptions" size="xs" :aria-label="`Kind of ${r.value || 'target'}`" /></td>
                    <td class="py-1.5">
                      <TextField v-model="r.value" :placeholder="SCOPE_KIND_META[r.kind].placeholder" input-class="font-mono text-[0.75rem]" :error="showErrors && !r.value.trim() ? 'Fill in the target or remove the row.' : null" aria-label="Target" />
                    </td>
                    <td class="hidden py-1.5 md:table-cell"><TextField v-model="r.notes" placeholder="Accounts, limits, test windows" aria-label="Notes" /></td>
                    <td class="hidden py-1.5 sm:table-cell"><Select v-model="r.systemId" :options="systemOptions" size="xs" aria-label="System" /></td>
                    <td class="py-1.5 text-right scope-actions">
                      <Menu :items="rowMenu(r, section.list)" placement="bottom-end">
                        <Button variant="ghost" size="sm" icon="ellipsis" square :aria-label="`Actions for ${r.value || 'this target'}`" />
                      </Menu>
                    </td>
                  </template>
                  <template v-else>
                    <td class="text-ink-2">
                      <span class="inline-flex items-center gap-1.5"><Icon :name="SCOPE_KIND_META[r.kind]?.icon ?? 'box'" :size="14" class="text-faint" />{{ SCOPE_KIND_META[r.kind]?.label ?? r.kind }}</span>
                    </td>
                    <td class="py-2 font-mono text-[0.75rem] text-ink"><TechText :text="r.value" /></td>
                    <td class="hidden py-2 text-muted md:table-cell">{{ r.notes }}</td>
                    <td class="hidden font-mono text-[0.75rem] text-ink-2 sm:table-cell">{{ r.systemId !== "none" ? systemKey(r.systemId) : "" }}</td>
                  </template>
                </tr>
              </tbody>
            </table>
          </div>
          <Button v-if="canEdit" variant="ghost" size="sm" icon="plus" class="mt-2" @click="add(section.inScope)">{{ section.inScope ? "Add a target" : "Add an exclusion" }}</Button>
        </section>
      </template>
    </template>

    <!-- Save bar -->
    <div v-if="canEdit && dirty" class="sticky bottom-4 z-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-raised px-4 py-2.5 shadow-[0_4px_18px_-6px_rgb(16_24_28/0.25)]">
      <p class="text-sm text-ink-2">You have unsaved changes to the scope.</p>
      <div class="flex gap-2">
        <Button variant="ghost" size="sm" @click="discard">Discard</Button>
        <Button variant="primary" size="sm" :loading="saving" @click="save">Save scope</Button>
      </div>
    </div>

    <Dialog v-model:open="bulkOpen" title="Paste a list of targets" description="One target per line. The kind is guessed from each line (URL, host, IP range); the choice below is used when it can't tell." size="md">
      <div class="flex flex-col gap-4">
        <TextArea v-model="bulk.text" :rows="7" mono autofocus placeholder="https://portal.example.com&#10;api.example.com&#10;10.20.0.0/24" />
        <div class="grid gap-3 sm:grid-cols-2">
          <Select v-model="bulk.kind" label="Otherwise treat as" :options="kindOptions" />
          <Select v-model="bulk.systemId" label="System" :options="systemOptions" />
        </div>
        <Segmented v-model="bulk.inScope" :options="[{ value: 'in', label: 'In scope' }, { value: 'out', label: 'Out of scope' }]" />
      </div>
      <template #footer>
        <Button variant="ghost" @click="bulkOpen = false">Cancel</Button>
        <Button variant="primary" :disabled="!bulkLines.length" @click="addBulk">{{ bulkLines.length ? `Add ${plural(bulkLines.length, "target")}` : "Add targets" }}</Button>
      </template>
    </Dialog>
  </PageBody>
</template>

<style scoped>
@container (width < 50rem) {
  .scope-rows, .scope-rows tbody { display: block; }
  .scope-rows thead { display: none; }
  .scope-rows tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.5rem;
    padding-block: 0.875rem;
    border-bottom: 1px solid var(--sk-line);
  }
  .scope-rows td { display: block; min-width: 0; height: auto; padding: 0; border: none; }
  .scope-rows td:not(:first-child, .scope-actions) { grid-column: 1 / -1; }
  .scope-rows .scope-actions { grid-area: 1 / 2; align-self: center; }
}
</style>
