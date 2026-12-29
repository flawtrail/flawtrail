<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import { Button, Dialog, EmptyState, Notice, toast, type MenuEntry } from "@flawtrail/ui";

// Attack paths: how small problems together became a big one. The team writes
// them here, the report draws them, and an import can propose some. One is
// edited at a time, in its place in the list.

const { engagement: e, refresh: refreshEngagement } = useEngagement();
useHead({ title: () => `Attack paths: ${e.value.code}` });
const canEdit = computed(() => e.value.access.canWrite);

interface Listed { items: AttackPathData[]; section: { id: string; title: string } | null }
const url = `/api/engagements/${e.value.id}/attack-paths`;
const [listed, inEngagement] = await Promise.all([
  useFetch<Listed>(url, { key: `attack-paths-${e.value.id}` }),
  useFetch<{ items: (PathFinding & { number: number | null })[] }>(`/api/engagements/${e.value.id}/findings`, { key: `attack-path-findings-${e.value.id}` }),
]);
const { data, refresh } = mustLoad(listed);
const { data: found } = mustLoad(inEngagement);
const paths = computed(() => data.value?.items ?? []);
const reload = () => Promise.all([refresh(), refreshEngagement()]);

// What a step can point at: every finding that somebody accepted.
const findings = computed(() => (found.value?.items ?? []).filter((f) => f.state !== "triage" && f.state !== "dismissed").sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9)));
/** Those, and what the path being edited already points at. */
const choices = (p?: AttackPathData) => [...findings.value, ...(p?.steps.flatMap((s) => (s.finding && !findings.value.some((f) => f.id === s.finding!.id) ? [s.finding] : [])) ?? [])];

// ── Writing ──
const NEW = "new";
const editing = ref<string | null>(null);
const dirty = ref(false);
const saving = ref(false);
/** Why it couldn't be saved. It stays with the form, so that what was written stays too. */
const error = ref<string | null>(null);
const empty: AttackPathDraft = { title: "", severity: "high", outcome: "", inReport: true, steps: [{ findingId: null, title: "", text: "" }, { findingId: null, title: "", text: "" }] };

/** Runs it at once, or asks first when a path has changes that would be lost. */
const pending = ref<(() => void) | null>(null);
function unlessDirty(go: () => void) {
  if (dirty.value) pending.value = go;
  else go();
}
function show(id: string | null) {
  editing.value = id;
  dirty.value = false;
  error.value = null;
}
const edit = (id: string) => unlessDirty(() => show(id));
const close = () => show(null);

async function save(draft: AttackPathDraft, p?: AttackPathData) {
  saving.value = true;
  error.value = null;
  try {
    if (p) await api(`/api/attack-paths/${p.id}`, { method: "PUT", body: { ...draft, known: p.updatedAt }, quiet: true });
    else await api(url, { method: "POST", body: draft, quiet: true });
    close();
    await reload();
    toast.success(p ? "Attack path saved" : "Attack path added");
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

/** For what is one click: api() says what went wrong, and the list shows how things are now. */
const attempt = (change: Promise<unknown>) => change.then(() => true, () => false).finally(reload);

const busy = ref<string | null>(null);
async function setInReport(p: AttackPathData, inReport: boolean) {
  busy.value = p.id;
  await attempt(api(`/api/attack-paths/${p.id}`, { method: "PUT", body: { ...draftOf(p), inReport, known: p.updatedAt } }));
  busy.value = null;
}

async function move(i: number, by: number) {
  const ids = paths.value.map((p) => p.id);
  const [id] = ids.splice(i, 1);
  ids.splice(i + by, 0, id!);
  await attempt(api(`${url}/order`, { method: "POST", body: { ids } }));
}

const removing = ref<AttackPathData | null>(null);
const removeOpen = computed({ get: () => !!removing.value, set: (v) => !v && (removing.value = null) });
async function remove() {
  const { id } = removing.value!;
  removing.value = null;
  if (await attempt(api(`/api/attack-paths/${id}`, { method: "DELETE" }))) toast.success("Attack path deleted");
}

const menu = (p: AttackPathData, i: number): MenuEntry[] =>
  canEdit.value
    ? [
        { label: "Edit", icon: "pencil-line", onSelect: () => edit(p.id) },
        { label: "Move up", icon: "arrow-up", disabled: i === 0, onSelect: () => move(i, -1) },
        { label: "Move down", icon: "arrow-down", disabled: i === paths.value.length - 1, onSelect: () => move(i, 1) },
        { label: p.inReport ? "Exclude from report" : "Include in report", icon: p.inReport ? "eye-off" : "file-check-2", onSelect: () => setInReport(p, !p.inReport) },
        { separator: true },
        { label: "Delete", icon: "trash-2", danger: true, onSelect: () => (removing.value = p) },
      ]
    : [];

// ── The report ──
const unseen = computed(() => canEdit.value && !data.value?.section && paths.value.some((p) => p.inReport));
const adding = ref(false);
async function addSection() {
  adding.value = true;
  const added = await attempt(api(`${url}/report`, { method: "POST" }));
  adding.value = false;
  if (added) toast.success("Added to the report", { description: "It is placed before the findings. You can move it.", action: { label: "Open the report", onClick: () => navigateTo(`/engagements/${e.value.id}/report`) } });
}

// ── Leaving with unsaved changes ──
onBeforeRouteLeave((to) => {
  if (!dirty.value) return true;
  pending.value = () => ((dirty.value = false), void navigateTo(to.fullPath));
  return false;
});
useEventListener(import.meta.client ? window : null, "beforeunload", (ev: BeforeUnloadEvent) => {
  if (dirty.value) ev.preventDefault();
});
const askOpen = computed({ get: () => !!pending.value, set: (v) => !v && (pending.value = null) });
function discard() {
  const go = pending.value;
  pending.value = null;
  close();
  go?.();
}
</script>

<template>
  <PageBody>
    <div class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 class="text-sm font-semibold text-ink">Attack paths</h2>
        <p class="mt-0.5 max-w-prose text-sm text-muted">How an attacker could combine findings, step by step.</p>
      </div>
      <Button v-if="canEdit && paths.length && editing !== NEW" variant="primary" size="sm" icon="plus" @click="edit(NEW)">New path</Button>
    </div>

    <Notice v-if="unseen" class="mb-5" icon="file-text">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p>The report has no section for attack paths yet.</p>
        <Button variant="secondary" size="sm" :loading="adding" @click="addSection">Add section</Button>
      </div>
    </Notice>

    <section v-if="editing === NEW" class="mb-8 rounded-lg border border-line bg-panel p-4 sm:p-5">
      <EngAttackPathForm v-model:dirty="dirty" is-new :draft="empty" :findings="choices()" :saving="saving" :error="error" @save="save($event)" @cancel="unlessDirty(close)" />
    </section>

    <div v-if="paths.length" class="flex flex-col">
      <div v-for="(p, i) in paths" :key="p.id" class="border-t border-line py-6 first:border-t-0 first:pt-1">
        <section v-if="editing === p.id" class="rounded-lg border border-line bg-panel p-4 sm:p-5">
          <EngAttackPathForm v-model:dirty="dirty" :draft="draftOf(p)" :findings="choices(p)" :saving="saving" :error="error" @save="save($event, p)" @cancel="unlessDirty(close)" />
        </section>
        <EngAttackPath v-else :path="p" :engagement-id="e.id" :menu="menu(p, i)" :can-edit="canEdit" :busy="busy === p.id" @include="setInReport(p, true)" />
      </div>
    </div>

    <EmptyState
      v-else-if="editing !== NEW"
      icon="route"
      title="No attack paths yet"
      :description="canEdit ? 'Show how several findings together lead to a serious attack. Add the findings in the order an attacker would use them.' : 'The team hasn\'t added any attack paths to this engagement.'"
      compact
    >
      <Button v-if="canEdit" variant="primary" icon="plus" @click="edit(NEW)">New path</Button>
    </EmptyState>

    <Dialog v-model:open="removeOpen" title="Delete this attack path?" :description="`“${removing?.title}” and its steps are deleted permanently. The findings are kept.`" size="sm">
      <template #footer>
        <Button variant="ghost" @click="removing = null">Cancel</Button>
        <Button variant="danger" @click="remove">Delete</Button>
      </template>
    </Dialog>
    <Dialog v-model:open="askOpen" title="Discard unsaved changes?" description="Your changes to this attack path aren't saved." size="sm">
      <template #footer>
        <Button variant="ghost" @click="pending = null">Keep editing</Button>
        <Button variant="danger" @click="discard">Discard changes</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
