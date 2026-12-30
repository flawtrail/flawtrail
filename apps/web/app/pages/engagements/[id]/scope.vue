<script setup lang="ts">
import { SCOPE_KINDS, SCOPE_KIND_META, type ScopeKind } from "@flawtrail/core";
import { targetKey } from "@flawtrail/plugin-kit/scope";
import { Button, Dialog, EmptyState, Icon, Menu, Segmented, Select, TextArea, TextField, clearSaveBar, type MenuEntry } from "@flawtrail/ui";

// What the team may test, and what it must leave alone. The lead edits the
// list as a table and saves it whole; everyone else reads it. What a plugin
// keeps up to date comes and goes by itself: of that, only the system is chosen.
// On a narrow screen a target is text, and its fields come when it is pressed.

const { engagement: e, refresh: reload } = useEngagement();
const { data: ws, load } = useWorkspace();
const canEdit = computed(() => e.value.access.canManage);
useHead({ title: () => `Scope: ${e.value.code}` });
if (canEdit.value) await load();

// ── What the asset inventory says about the targets ──
const team = computed(() => e.value.access.view === "full");
const { data: inventory, refresh: look } = canFail(await useFetch<ScopeInventory>(() => `/api/engagements/${e.value.id}/inventory`, { immediate: team.value, watch: false }));
const refresh = async () => void (await Promise.all([reload(), team.value && look()]));
const may = computed(() => inventory.value?.may ?? { enrich: false, give: false });

interface Target { key: string; kind: ScopeKind; value: string; notes: string; inScope: boolean; systemId: string }
interface Row extends Target { /** Written here just now. */ fresh?: boolean }
let seq = 0;
const asTarget = (s: EngagementDetail["scope"][number], key: string): Target => ({ key, kind: s.kind as ScopeKind, value: s.value, notes: s.notes, inScope: s.inScope, systemId: s.system?.id ?? "none" });
const theirs = () => e.value.scope.filter((s) => !s.from);
const toRows = (): Row[] => theirs().map((s) => asTarget(s, `r${seq++}`));
const rows = ref<Row[]>(toRows());
const snapshot = (r: Row[]) => JSON.stringify(r.map(({ key: _k, fresh: _f, ...x }) => x));
const saved = ref(snapshot(rows.value));
/** The rows as the server had them, so that it notices when somebody else saved others. */
const known = ref(theirs().map((s) => s.id));
/** The systems chosen here for targets of a plugin, by the target. */
const chosen = ref<Record<string, string>>({});
const changed = computed(() => e.value.scope.filter((s) => s.from && chosen.value[s.id] !== undefined && chosen.value[s.id] !== (s.system?.id ?? "none")).map((s) => s.id));
const edited = computed(() => snapshot(rows.value) !== saved.value);
const dirty = computed(() => edited.value || !!changed.value.length);
const UNSAVED = "scope-unsaved";
watch(dirty, (now) => {
  clearSaveBar();
  if (!now) toast.dismiss(UNSAVED);
}, { flush: "post" });
function start() {
  rows.value = toRows();
  saved.value = snapshot(rows.value);
  known.value = theirs().map((s) => s.id);
}
watch(() => e.value.scope, () => void (edited.value || start()));

// ── What a plugin keeps up to date ──
type Brought = Target & { from: EngagementDetail["scopeFrom"][number] };
const brought = computed(() => e.value.scope.flatMap((s): Brought[] => {
  const from = e.value.scopeFrom.find((p) => p.id === s.from);
  return from ? [{ ...asTarget(s, s.id), from }] : [];
}));
const { plugins } = usePlugins();
/** Each plugin, how many targets are its own, and its button for this engagement, where it is told what to keep. */
const keepers = computed(() => e.value.scopeFrom.map((from) => {
  const plugin = plugins.value.find((p) => p.id === from.id);
  const action = canEdit.value ? plugin?.actions.find((a) => a.places.includes("engagement")) : undefined;
  return { from, count: brought.value.filter((t) => t.from.id === from.id).length, press: plugin && action ? { label: action.label, run: () => pressPlugin({ plugin, action, place: { engagementId: e.value.id }, done: refresh }) } : null };
}));

// ── Both sides ──
/** Targets on a side that show before somebody asks for all of them. A bug bounty programme can have many hundreds. */
const SHOWN = 100;
const whole = reactive({ in: false, out: false });
const sides = computed(() => {
  const keys = (inScope: boolean) => new Set([...rows.value, ...brought.value].filter((t) => t.inScope === inScope && t.value.trim()).map((t) => targetKey(t.value)));
  const keysIn = keys(true), keysOut = keys(false);
  const side = (inScope: boolean) => {
    /** People and a plugin don't agree about it, or two plugins don't. */
    const both = (t: Target) => (inScope ? keysOut : keysIn).has(targetKey(t.value));
    const own = rows.value.filter((r) => r.inScope === inScope);
    const others = brought.value.filter((t) => t.inScope === inScope).map((t) => ({ t, both: both(t) })).sort((a, b) => Number(b.both) - Number(a.both));
    const all = [...own.map((t) => ({ t, row: t, from: null, both: both(t) })), ...others.map(({ t, both }) => ({ t, row: null, from: t.from, both }))];
    return { inScope, own, all, shown: whole[inScope ? "in" : "out"] ? all : all.filter((x, i) => i < SHOWN || x.row?.fresh) };
  };
  return [
    { ...side(true), title: "In scope", icon: "circle-check", tone: "text-success" },
    { ...side(false), title: "Out of scope", icon: "circle-slash", tone: "text-danger" },
  ];
});
const BOTH = (t: Target) => (t.inScope ? "Also listed as out of scope. Find out before you test it." : "Also listed as in scope.");
const kindOptions = SCOPE_KINDS.map((k) => ({ value: k, label: SCOPE_KIND_META[k].label, icon: SCOPE_KIND_META[k].icon }));
/** What can be tested here: systems of whoever the engagement is for. */
const choice = computed(() => ws.value?.systems.filter((s) => s.customerId === (e.value.customer?.id ?? null)) ?? e.value.systems);
const systemOptions = computed(() => [{ value: "none", label: "No system" }, ...choice.value.map((s) => ({ value: s.id, label: `${s.key}  ${s.name}` }))]);
const systemKey = (id: string) => (ws.value?.systems ?? e.value.systems).find((s) => s.id === id)?.key;

// ── What was taken from the inventory ──
/** What the team took over about a target. One that was just rewritten is another target. */
const takenFor = (t: { kind: string; value: string }) => (t.value.trim() ? inventory.value?.targets.find((x) => x.target === scopeTarget(t)) : undefined);
/** The window that is open: for all targets or only one, everything about one target, or what goes back. */
const enriching = ref<{ target?: string } | null>(null);
const looking = ref<string | null>(null);
const giving = ref(false);
const looked = computed(() => {
  const t = [...rows.value, ...brought.value].find((x) => x.inScope && scopeTarget(x) === looking.value);
  const taken = t && takenFor(t);
  return t && taken?.fields.length ? { t, row: rows.value.find((r) => r.key === t.key) ?? null, fields: taken.fields } : null;
});
watch(looked, (now) => !now && (looking.value = null));
const isSaved = (t: Target) => e.value.scope.some((s) => s.inScope && scopeTarget(s) === scopeTarget(t));
const withNews = computed(() => inventory.value?.targets.filter((t) => t.fields.some((f) => f.news)) ?? []);
/** The next target with news, or the first one. */
const showNews = () => (looking.value = withNews.value.find((t) => t.target !== looking.value)?.target ?? null);
/** Both are saved with the rest of the scope, where it is checked who may choose which system. */
function useSystem(id: string) {
  const { t, row } = looked.value!;
  if (row) row.systemId = id;
  else chosen.value = { ...chosen.value, [t.key]: id };
  looking.value = null;
}
function addNote(text: string) {
  const row = looked.value?.row;
  if (row) row.notes = [row.notes.trim(), text].filter(Boolean).join(" ");
  looking.value = null;
}

// ── Editing ──
/** The target whose fields show where there is no room for all of them. */
const opened = ref<string | null>(null);
const isOpen = (t: Target, r: Row | null) => opened.value === t.key || !!(r && (r.fresh || !r.value.trim()));
function openRow(key: string) {
  opened.value = key;
  nextTick(() => document.querySelector<HTMLElement>(`[data-scope-row="${key}"] :is(input, [role="combobox"])`)?.focus());
}
const showErrors = ref(false);
function add(inScope: boolean) {
  const last = [...rows.value].reverse().find((r) => r.inScope === inScope);
  const row: Row = { key: `r${seq++}`, kind: last?.kind ?? "url", value: "", notes: "", inScope, systemId: last?.systemId ?? (e.value.systems.length === 1 ? e.value.systems[0]!.id : "none"), fresh: true };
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
    ...(may.value.enrich && r.inScope ? [{ label: $t("inventory.scope.button"), icon: "network", disabled: !isSaved(r), onSelect: () => void (enriching.value = { target: scopeTarget(r) }) }] : []),
    { separator: true },
    { label: "Remove", icon: "trash-2", danger: true, onSelect: () => remove(r) },
  ];
}
function discard() {
  start();
  chosen.value = {};
  showErrors.value = false;
}

const saving = ref(false);
async function save() {
  const blank = rows.value.filter((r) => !r.value.trim());
  if (blank.length) {
    showErrors.value = true;
    toast.error(blank.length === 1 ? "One target is empty" : `${blank.length} targets are empty`, { description: `Fill ${blank.length === 1 ? "it in or remove it" : "them in or remove them"}, then save.` });
    return;
  }
  saving.value = true;
  try {
    const ordered = sides.value.flatMap((s) => s.own);
    const systemOf = (id: string) => (id === "none" ? null : id);
    const r = await api<{ known: string[] }>(`/api/engagements/${e.value.id}/scope`, {
      method: "PUT",
      body: { items: ordered.map((r) => ({ kind: r.kind, value: r.value.trim(), notes: r.notes.trim(), inScope: r.inScope, systemId: systemOf(r.systemId) })), systems: changed.value.map((id) => ({ id, systemId: systemOf(chosen.value[id]!) })), known: known.value },
    });
    known.value = r.known;
    saved.value = snapshot(rows.value);
    showErrors.value = false;
    toast.success("Scope saved");
    await refresh();
    chosen.value = {};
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
  for (const v of bulkLines.value) rows.value.push({ key: `r${seq++}`, kind: guessKind(v), value: v, notes: "", inScope: bulk.inScope === "in", systemId: bulk.systemId, fresh: true });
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
    id: UNSAVED,
    description: "Save your changes, or leave without saving.",
    action: { label: "Leave anyway", onClick: () => (discard(), navigateTo(to.fullPath)) },
  });
  return false;
});
</script>

<template>
  <PageBody width="xl" :reads="!canEdit">
    <section class="mb-10" aria-labelledby="scope-systems">
      <h2 id="scope-systems" class="text-sm font-semibold text-ink">Systems under test</h2>
      <p class="mb-3 mt-0.5 text-sm text-muted">Findings are linked to these systems. The system owners get them when the report is delivered.</p>
      <EngSystemPicker v-if="canEdit" v-model="systemIds" :systems="choice" />
      <ul v-else-if="e.systems.length" class="flex flex-wrap gap-2">
        <li v-for="s in e.systems" :key="s.id" class="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-sm">
          <span class="font-mono text-[0.75rem] font-medium text-ink-2">{{ s.key }}</span>{{ s.name }}
        </li>
      </ul>
      <p v-else class="text-sm text-faint">No systems yet.</p>
    </section>

    <div class="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 class="text-sm font-semibold text-ink">Targets</h2>
        <p class="mt-0.5 text-sm text-muted">{{ canEdit ? "What the team may test, and what it must not. Shown in the scope section of the report." : "What the team may test, and what it must not." }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button v-if="canEdit" variant="secondary" size="sm" icon="list-plus" @click="openBulk">Paste a list</Button>
        <Button v-if="may.enrich && e.scope.some((s) => s.inScope)" variant="secondary" size="sm" icon="network" @click="enriching = {}">{{ $t("inventory.scope.button") }}</Button>
        <Button v-if="may.give" variant="secondary" size="sm" icon="upload" @click="giving = true">{{ $t("inventory.gives.open") }}</Button>
      </div>
    </div>

    <div v-if="withNews.length" class="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-raised px-4 py-3 text-sm">
      <Icon name="refresh-cw" :size="16" class="shrink-0 text-info" />
      <p class="min-w-0 flex-1 basis-64 text-ink-2"><span class="font-medium text-ink">{{ $t("inventory.scope.news", { count: withNews.length }) }}.</span> {{ $t("inventory.scope.newsHelp") }}</p>
      <Button variant="secondary" size="sm" @click="showNews">{{ $t("inventory.scope.look") }}</Button>
    </div>

    <p v-for="k in keepers" :key="k.from.id" class="mb-5 flex items-start gap-3 rounded-lg border border-line bg-raised px-4 py-3 text-sm text-ink-2">
      <PluginIcon :plugin="k.from" :size="20" class="mt-px" />
      <span class="min-w-0">
        The plugin {{ k.from.name }} keeps {{ plural(k.count, "target") }} here up to date.
        <template v-if="canEdit">You can choose {{ k.count === 1 ? "its system" : "their systems" }}, but nothing else about {{ k.count === 1 ? "it" : "them" }}, because the next update would undo it.<template v-if="k.press"> To stop the updates, open <button type="button" class="font-medium sk-link" @click="k.press.run">{{ k.press.label }}</button>.</template></template>
      </span>
    </p>

    <EmptyState v-if="!rows.length && !brought.length" icon="crosshair" title="No targets yet" :description="canEdit ? 'Add the URLs, hosts, IP ranges and apps the team may test. Paste a list to add several at once.' : 'The engagement lead hasn\'t set the scope yet.'" compact>
      <template v-if="canEdit">
        <Button variant="primary" icon="plus" @click="add(true)">Add a target</Button>
        <Button variant="secondary" icon="list-plus" @click="openBulk">Paste a list</Button>
      </template>
    </EmptyState>

    <template v-else>
      <template v-for="section in sides" :key="section.title">
        <section v-if="section.all.length || canEdit" class="mb-8" :aria-label="section.title">
          <h3 class="mb-1 flex items-center gap-2 text-sm font-medium text-ink">
            <Icon :name="section.icon" :size="15" :class="section.tone" />{{ section.title }}
            <span class="text-xs tabular-nums text-faint">{{ section.all.length }}</span>
          </h3>
          <p v-if="!section.inScope" class="mb-2 text-xs text-muted">Don't test these, even if they can be reached from the targets above.</p>

          <div class="@container">
            <table v-if="section.all.length" :aria-label="section.title" class="sk-table scope-rows">
              <thead>
                <tr>
                  <th class="w-40">Type</th>
                  <th>Target</th>
                  <th class="hidden md:table-cell">Notes</th>
                  <th class="hidden w-44 sm:table-cell">System</th>
                  <th v-if="canEdit" class="w-10"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="{ t, row: r, from, both } in section.shown" :key="t.key" :data-scope-row="t.key" :data-open="canEdit && isOpen(t, r) || undefined" :data-more="both || (t.inScope && !!takenFor(t)) || undefined">
                  <td class="scope-text">
                    <component :is="canEdit ? 'button' : 'div'" :type="canEdit ? 'button' : undefined" :class="['flex w-full items-start gap-2.5 rounded-md text-left', canEdit && 'outline-offset-4 hover:bg-hover']" @click="canEdit && openRow(t.key)">
                      <Icon :name="SCOPE_KIND_META[t.kind]?.icon ?? 'box'" :size="15" class="mt-0.5 shrink-0 text-faint" />
                      <span class="min-w-0 flex-1">
                        <span class="sr-only">{{ SCOPE_KIND_META[t.kind]?.label ?? t.kind }}</span>
                        <TechText :text="t.value" class="block font-mono text-[0.8125rem] leading-5 text-ink" />
                        <span v-if="t.notes" class="mt-0.5 block text-sm text-muted">{{ t.notes }}</span>
                        <span v-if="t.systemId !== 'none'" class="mt-0.5 block font-mono text-xs text-ink-2">{{ systemKey(t.systemId) }}</span>
                        <span v-if="both" class="mt-1 flex items-start gap-1.5 text-xs text-warning"><Icon name="triangle-alert" :size="12" class="mt-0.5 shrink-0" />{{ BOTH(t) }}</span>
                        <span v-if="canEdit" class="sr-only">{{ $t("app.common.edit") }}</span>
                      </span>
                    </component>
                    <EngInventoryLine v-if="t.inScope && takenFor(t)" class="pl-[1.5625rem]" :about="t.value" :fields="takenFor(t)!.fields" @open="looking = scopeTarget(t)" />
                  </td>
                  <template v-if="canEdit && r">
                    <td class="py-1.5"><Select v-model="r.kind" :options="kindOptions" size="xs" :aria-label="`Type of ${r.value || 'target'}`" /></td>
                    <td class="py-1.5">
                      <TextField v-model="r.value" :placeholder="SCOPE_KIND_META[r.kind].placeholder" input-class="font-mono text-[0.75rem] pointer-coarse:text-[1rem]" :error="showErrors && !r.value.trim() ? 'Fill in the target or remove the row.' : null" aria-label="Target" />
                      <p v-if="both" class="mt-1 flex items-center gap-1.5 text-xs text-warning"><Icon name="triangle-alert" :size="12" />{{ BOTH(r) }}</p>
                      <EngInventoryLine v-if="r.inScope && takenFor(r)" class="px-[0.6875rem]" :about="r.value" :fields="takenFor(r)!.fields" @open="looking = scopeTarget(r)" />
                    </td>
                    <td class="hidden py-1.5 md:table-cell"><TextField v-model="r.notes" placeholder="Accounts, restrictions, testing hours" aria-label="Notes" /></td>
                    <td class="hidden py-1.5 sm:table-cell"><Select v-model="r.systemId" :options="systemOptions" size="xs" aria-label="System" /></td>
                    <td class="py-1.5 text-right scope-actions">
                      <Menu :items="rowMenu(r, section.own)" placement="bottom-end">
                        <Button variant="ghost" size="sm" icon="ellipsis" square :aria-label="`Actions for ${r.value || 'this target'}`" />
                      </Menu>
                    </td>
                  </template>
                  <template v-else>
                    <td class="scope-words text-ink-2">
                      <span class="inline-flex items-center gap-1.5"><Icon :name="SCOPE_KIND_META[t.kind]?.icon ?? 'box'" :size="14" class="text-faint" />{{ SCOPE_KIND_META[t.kind]?.label ?? t.kind }}</span>
                    </td>
                    <td class="scope-words py-2">
                      <TechText :text="t.value" class="font-mono text-[0.75rem] text-ink" />
                      <p v-if="both" class="mt-1 flex items-center gap-1.5 text-xs text-warning"><Icon name="triangle-alert" :size="12" />{{ BOTH(t) }}</p>
                      <EngInventoryLine v-if="t.inScope && takenFor(t)" :about="t.value" :fields="takenFor(t)!.fields" @open="looking = scopeTarget(t)" />
                    </td>
                    <td class="scope-words hidden py-2 text-muted md:table-cell">{{ t.notes }}</td>
                    <td v-if="canEdit" class="hidden py-1.5 sm:table-cell"><Select :model-value="chosen[t.key] ?? t.systemId" :options="systemOptions" size="xs" :aria-label="`System of ${t.value}`" @update:model-value="chosen[t.key] = $event ?? 'none'" /></td>
                    <td v-else class="scope-words hidden font-mono text-[0.75rem] text-ink-2 sm:table-cell">{{ t.systemId !== "none" ? systemKey(t.systemId) : "" }}</td>
                    <td v-if="canEdit" class="py-1.5 scope-actions scope-brought"><template v-if="from"><PluginIcon :plugin="from" :size="18" class="mx-auto" :title="`From ${pluginOrigin(from)}`" /><span class="sr-only">From {{ pluginOrigin(from) }}</span></template></td>
                  </template>
                </tr>
              </tbody>
            </table>
          </div>
          <Button v-if="section.shown.length < section.all.length" variant="secondary" size="sm" class="mt-3" @click="whole[section.inScope ? 'in' : 'out'] = true">Show all {{ section.all.length }}</Button>
          <Button v-if="canEdit" variant="ghost" size="sm" icon="plus" class="mt-2" @click="add(section.inScope)">{{ section.inScope ? "Add a target" : "Add an exclusion" }}</Button>
        </section>
      </template>
    </template>

    <!-- Save bar -->
    <div v-if="canEdit && dirty" data-save-bar class="sticky bottom-4 z-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-raised px-4 py-2.5 shadow-[0_4px_18px_-6px_rgb(16_24_28/0.25)]">
      <p class="text-sm text-ink-2">You have unsaved changes to the scope.</p>
      <div class="flex gap-2">
        <Button variant="ghost" size="sm" @click="discard">Discard</Button>
        <Button variant="primary" size="sm" :loading="saving" @click="save">Save scope</Button>
      </div>
    </div>

    <LazyEngInventoryDialog v-if="enriching" :engagement-id="e.id" :target="enriching.target" @close="enriching = null" @done="look()" />
    <LazyEngInventoryGive v-if="giving" :engagement-id="e.id" @close="giving = false" @sent="look()" />
    <LazyEngInventorySheet
      v-if="looked"
      :key="looking!"
      :engagement-id="e.id"
      :about="looked.t.value"
      :target="looking!"
      :fields="looked.fields"
      :write="inventory!.write"
      :can-change="may.enrich"
      :customer="e.customer?.id ?? null"
      :systems="canEdit ? choice : null"
      :system-id="looked.row ? looked.row.systemId : (chosen[looked.t.key] ?? looked.t.systemId)"
      :notes="canEdit && !!looked.row"
      :next="withNews.filter((t) => t.target !== looking).length"
      @close="looking = null"
      @changed="look()"
      @next="showNews"
      @system="useSystem"
      @note="addNote"
    />

    <Dialog v-model:open="bulkOpen" title="Paste a list of targets" description="One target per line. The type (URL, host, IP range) is detected automatically." size="md">
      <div class="flex flex-col gap-4">
        <TextArea v-model="bulk.text" aria-label="Targets" :rows="7" mono autofocus placeholder="https://portal.example.com&#10;api.example.com&#10;10.20.0.0/24" />
        <div class="grid gap-3 sm:grid-cols-2">
          <Select v-model="bulk.kind" label="Type if not detected" :options="kindOptions" />
          <Select v-model="bulk.systemId" label="System" :options="systemOptions" />
        </div>
        <Segmented v-model="bulk.inScope" aria-label="Add the targets to" :options="[{ value: 'in', label: 'In scope' }, { value: 'out', label: 'Out of scope' }]" />
      </div>
      <template #footer>
        <Button variant="ghost" @click="bulkOpen = false">Cancel</Button>
        <Button variant="primary" :disabled="!bulkLines.length" @click="addBulk">{{ bulkLines.length ? `Add ${plural(bulkLines.length, "target")}` : "Add targets" }}</Button>
      </template>
    </Dialog>
  </PageBody>
</template>

<style scoped>
.scope-text { display: none; }
/* With more under a target, everything beside it stays on the target's line: fields by their top edge, text and buttons in the middle of it. */
@container (width >= 50rem) {
  .scope-rows tr[data-more] > td { vertical-align: top; }
  .scope-rows tr[data-more] > .scope-actions { padding-top: 0.625rem; }
  .scope-rows tr[data-more] > .scope-brought { padding-top: 0.9375rem; }
  .scope-rows tr[data-more] > .scope-words { padding-top: 0.875rem; line-height: 1.25rem; }
}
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
  .scope-rows td:not(.scope-text, .scope-text + td, .scope-actions) { grid-column: 1 / -1; }
  .scope-rows .scope-actions { grid-area: 1 / 2; align-self: center; }
  .scope-rows tr:not([data-open]) td:not(.scope-text, .scope-actions), .scope-rows tr[data-open] .scope-text { display: none; }
  .scope-rows tr:not([data-open]) { padding-block: 0.625rem; }
  .scope-rows tr:not([data-open]) .scope-actions { align-self: start; }
}
</style>
