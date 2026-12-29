<script setup lang="ts">
import { Button, Dialog, EmptyState, Icon, Kbd, Menu, Popover, Segmented, TextButton, TextField, type MenuEntry } from "@flawtrail/ui";
import { onKeyStroke } from "@vueuse/core";
import type { PickableFinding } from "~/components/engagement/EngFindingPicker.vue";

// Methodology checklists (WSTG, API Top 10, MASVS …): what was tested, what
// passed, and which finding a failed check became. Keys: j/k to move, 1–5 to
// set the status, n to write a note, o for how to test it.

interface Item {
  id: string;
  ref: string;
  section: string;
  title: string;
  guidance: string;
  status: string;
  note: string;
  updatedAt: string;
  finding: { id: string; ref: string | null; title: string; severity: string } | null;
}
interface Checklist { id: string; name: string; templateId: string | null; items: Item[] }

const { engagement: e, refresh: refreshEngagement } = useEngagement();
useHead({ title: () => `Checklists: ${e.value.code}` });
const { data, error, refresh } = canFail(await useFetch<{ canEdit: boolean; items: Checklist[] }>(() => `/api/engagements/${e.value.id}/checklists`, {
  key: `engagement-checklists-${e.value.id}`,
  default: () => ({ canEdit: false, items: [] }),
  // An item changes in place, and shows that at once.
  deep: true,
}));
const canEdit = computed(() => data.value.canEdit);

const STATUSES = [
  { value: "untested", label: "Not tested", icon: "circle-dashed", tone: "text-faint", key: "1" },
  { value: "in_progress", label: "In progress", icon: "circle-dot", tone: "text-info", key: "2" },
  { value: "pass", label: "Passed", icon: "circle-check", tone: "text-success", key: "3" },
  { value: "fail", label: "Failed", icon: "circle-alert", tone: "text-danger", key: "4" },
  { value: "na", label: "Not applicable", icon: "circle-slash", tone: "text-muted", key: "5" },
] as const;
const statusOf = (s: string) => STATUSES.find((x) => x.value === s) ?? STATUSES[0];

// ── Filter and sections ──
type Show = "all" | "todo" | "failed";
const show = ref<Show>("all");
const visibleItems = (c: Checklist) => c.items.filter((i) => show.value === "all" || (show.value === "todo" ? i.status === "untested" || i.status === "in_progress" : i.status === "fail"));
function sections(c: Checklist) {
  const out: { name: string; items: Item[]; done: number; total: number }[] = [];
  for (const i of c.items) {
    let s = out.find((x) => x.name === i.section);
    if (!s) out.push((s = { name: i.section, items: [], done: 0, total: 0 }));
    s.total++;
    if (i.status !== "untested" && i.status !== "in_progress") s.done++;
  }
  const vis = new Set(visibleItems(c).map((i) => i.id));
  for (const s of out) s.items = c.items.filter((i) => i.section === s.name && vis.has(i.id));
  return out.filter((s) => s.items.length);
}
const progress = (c: Checklist) => {
  const n = (st: string) => c.items.filter((i) => i.status === st).length;
  return { total: c.items.length, pass: n("pass"), fail: n("fail"), na: n("na"), progress: n("in_progress"), done: c.items.length - n("untested") - n("in_progress") };
};
const collapsed = ref(new Set<string>());
function toggleSection(key: string) {
  const s = new Set(collapsed.value);
  if (s.has(key)) s.delete(key);
  else s.add(key);
  collapsed.value = s;
}
const order = computed(() => data.value.items.flatMap((c) => sections(c).filter((s) => !collapsed.value.has(`${c.id}:${s.name}`)).flatMap((s) => s.items)));

// ── Changing items ──
async function patch(item: Item, body: Partial<{ status: string; note: string; findingId: string | null }>) {
  const before = { status: item.status, note: item.note, finding: item.finding };
  if (body.status) item.status = body.status;
  if (body.note !== undefined) item.note = body.note;
  try {
    const r = await api<{ status: string; note: string; findingId: string | null }>(`/api/checklist-items/${item.id}`, { method: "PATCH", body });
    item.status = r.status;
    item.note = r.note;
    if (!r.findingId) item.finding = null;
  } catch {
    Object.assign(item, before);
  }
}
const setStatus = (item: Item, status: string) => item.status !== status && patch(item, { status });
const statusMenu = (item: Item): MenuEntry[] => STATUSES.map((s) => ({ label: s.label, icon: s.icon, shortcut: s.key, checked: item.status === s.value, onSelect: () => setStatus(item, s.value) }));

const noteFor = ref<string | null>(null);
const noteText = ref("");
function editNote(item: Item) {
  if (!canEdit.value) return;
  noteFor.value = item.id;
  noteText.value = item.note;
  nextTick(() => document.querySelector<HTMLInputElement>(`[data-note="${item.id}"] input`)?.focus());
}
async function saveNote(item: Item) {
  if (noteFor.value !== item.id) return;
  noteFor.value = null;
  if (noteText.value.trim() !== item.note) await patch(item, { note: noteText.value.trim() });
}

const guidanceOpen = ref(new Set<string>());
function toggleGuidance(id: string) {
  const s = new Set(guidanceOpen.value);
  if (s.has(id)) s.delete(id);
  else s.add(id);
  guidanceOpen.value = s;
}

// ── Linking a finding (a failed check usually becomes one) ──
const findings = ref<PickableFinding[]>([]);
const linkFor = ref<string | null>(null);
async function loadFindings() {
  const r = await $fetch<{ items: (PickableFinding & { state: string; number: number | null })[] }>(`/api/engagements/${e.value.id}/findings`);
  findings.value = r.items.filter((f) => f.state !== "triage" && f.state !== "dismissed").sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9));
}
async function link(item: Item, findingId: string) {
  linkFor.value = null;
  const f = findings.value.find((x) => x.id === findingId);
  if (f) item.finding = { id: f.id, ref: f.ref, title: f.title, severity: f.severity };
  await patch(item, { findingId });
}

// ── Checklists ──
interface Template { id: string; name: string; items: number; archived: boolean }
const templates = ref<Template[] | null>(null);
const templatesFailed = ref(false);
async function loadTemplates() {
  if (templates.value) return;
  templatesFailed.value = false;
  try {
    templates.value = await $fetch<Template[]>("/api/checklist-templates");
  } catch {
    templatesFailed.value = true;
  }
}
const addMenu = computed<MenuEntry[]>(() => {
  const used = new Set(data.value.items.map((c) => c.templateId));
  const list = (templates.value ?? []).filter((t) => !t.archived);
  if (templatesFailed.value) return [{ label: "Couldn't load the checklists. Close this and try again.", disabled: true }];
  if (!templates.value) return [{ label: "Loading…", disabled: true }];
  if (!list.length) return [{ label: "The library has no checklists yet", disabled: true }];
  return list.map((t) => ({ label: t.name, description: `${plural(t.items, "check")}${used.has(t.id) ? ", already added" : ""}`, icon: "list-checks", onSelect: () => addChecklist(t) }));
});
async function addChecklist(t: Template) {
  await api(`/api/engagements/${e.value.id}/checklists`, { method: "POST", body: { templateId: t.id } });
  toast.success(`Added ${t.name}`);
  await Promise.all([refresh(), refreshEngagement()]);
}
const removing = ref<Checklist | null>(null);
const removeOpen = computed({ get: () => !!removing.value, set: (v) => !v && (removing.value = null) });
async function removeChecklist() {
  const c = removing.value;
  if (!c) return;
  await api(`/api/checklists/${c.id}`, { method: "DELETE" });
  removing.value = null;
  toast.success(`Removed ${c.name}`);
  await Promise.all([refresh(), refreshEngagement()]);
}

// ── Keyboard ──
const focused = ref<string | null>(null);
function moveFocus(d: number) {
  const list = order.value;
  if (!list.length) return;
  const i = list.findIndex((x) => x.id === focused.value);
  focused.value = list[Math.max(0, Math.min(list.length - 1, i < 0 ? 0 : i + d))]!.id;
  nextTick(() => document.querySelector(`[data-check="${focused.value}"]`)?.scrollIntoView({ block: "nearest" }));
}
onKeyStroke(true, (ev) => {
  if (keyTaken(ev)) return;
  const item = order.value.find((x) => x.id === focused.value);
  if (ev.key === "j" || ev.key === "ArrowDown") moveFocus(1);
  else if (ev.key === "k" || ev.key === "ArrowUp") moveFocus(-1);
  else if (item && canEdit.value && /^[1-5]$/.test(ev.key)) setStatus(item, STATUSES[Number(ev.key) - 1]!.value);
  else if (item && canEdit.value && ev.key === "n") editNote(item);
  else if (item && ev.key === "o") toggleGuidance(item.id);
  else return;
  ev.preventDefault();
});
</script>

<template>
  <PageBody width="lg">
    <div v-if="data.items.length" class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <Segmented v-model="show" aria-label="Checks to show" :options="[{ value: 'all', label: 'All checks' }, { value: 'todo', label: 'To do' }, { value: 'failed', label: 'Failed' }]" />
      <Menu v-if="canEdit" :items="addMenu" placement="bottom-end" width="w-80" @update:open="(open) => open && loadTemplates()">
        <Button variant="secondary" icon="list-plus" class="ml-auto">Add checklist</Button>
      </Menu>
    </div>

    <LoadFailed v-if="error" title="Couldn't load the checklists" :again="refresh" />
    <EmptyState
      v-else-if="!data.items.length"
      icon="list-checks"
      title="No checklists yet"
      :description="canEdit ? 'Add a methodology from the library, such as OWASP WSTG, API Top 10 or MASVS, and check off each item as you test. Failed checks can be linked to findings.' : 'The team hasn\'t added a checklist to this engagement.'"
    >
      <Menu v-if="canEdit" :items="addMenu" width="w-80" @update:open="(open) => open && loadTemplates()">
        <Button variant="primary" icon="list-plus">Add checklist</Button>
      </Menu>
    </EmptyState>

    <section v-for="c in data.items" :key="c.id" class="mb-12" :aria-labelledby="`cl-${c.id}`">
      <header class="mb-3 flex flex-wrap items-start gap-x-4 gap-y-2">
        <div class="min-w-0 flex-1 max-sm:basis-full">
          <h2 :id="`cl-${c.id}`" class="text-md font-semibold text-ink [overflow-wrap:anywhere]">{{ c.name }}</h2>
          <p class="mt-0.5 text-sm text-muted">
            <span>{{ progress(c).done }} of {{ progress(c).total }} checked</span><span v-if="progress(c).fail">, <span class="font-medium text-danger">{{ progress(c).fail }} failed</span></span><span v-if="progress(c).progress">, {{ progress(c).progress }} in progress</span>
          </p>
        </div>
        <div class="flex items-center gap-2 max-sm:w-full">
          <div class="flex h-1.5 w-40 max-sm:flex-1 overflow-hidden rounded-full bg-sunken" role="img" :aria-label="`${progress(c).pass} passed, ${progress(c).fail} failed, ${progress(c).na} not applicable, of ${progress(c).total}`">
            <span class="h-full bg-success" :style="{ width: `${(progress(c).pass / Math.max(progress(c).total, 1)) * 100}%` }" />
            <span class="h-full bg-danger" :style="{ width: `${(progress(c).fail / Math.max(progress(c).total, 1)) * 100}%` }" />
            <span class="h-full bg-line-strong" :style="{ width: `${(progress(c).na / Math.max(progress(c).total, 1)) * 100}%` }" />
          </div>
          <Menu v-if="e.access.canManage" :items="[{ label: 'Remove checklist', icon: 'trash-2', danger: true, onSelect: () => (removing = c) }]" placement="bottom-end">
            <Button variant="ghost" size="sm" icon="ellipsis" square :aria-label="`Actions for ${c.name}`" />
          </Menu>
        </div>
      </header>

      <p v-if="!sections(c).length" class="border-t border-line py-4 text-sm text-muted">{{ show === "failed" ? "No failed checks." : "All checks are done." }}</p>

      <div v-for="s in sections(c)" :key="s.name" class="border-t border-line">
        <button
          type="button"
          class="flex w-full items-center gap-2 py-2.5 text-left text-sm font-medium text-ink hover:text-ink-2"
          :aria-expanded="!collapsed.has(`${c.id}:${s.name}`)"
          @click="toggleSection(`${c.id}:${s.name}`)"
        >
          <Icon :name="collapsed.has(`${c.id}:${s.name}`) ? 'chevron-right' : 'chevron-down'" :size="14" class="text-faint" />
          <span class="flex-1 [overflow-wrap:anywhere]">{{ s.name || "Checks" }}</span>
          <span class="text-xs font-normal tabular-nums text-muted">{{ s.done }}/{{ s.total }}</span>
        </button>
        <ul v-if="!collapsed.has(`${c.id}:${s.name}`)" class="pb-2">
          <li
            v-for="i in s.items"
            :key="i.id"
            :data-check="i.id"
            :class="['group -mx-2 flex gap-3 rounded-md px-2 py-1.5 max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)] max-md:gap-1 max-md:border-t max-md:border-line max-md:py-3', focused === i.id ? 'bg-active' : 'hover:bg-hover/60']"
            @click="focused = i.id"
          >
            <Menu v-if="canEdit" :items="statusMenu(i)" width="w-52">
              <button
                type="button"
                :class="['mt-px md:-ml-1.5 inline-flex h-6 w-[7.875rem] shrink-0 items-center gap-1.5 rounded-md max-md:h-9 max-md:w-auto max-md:bg-sunken px-1.5 text-xs font-medium hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent', statusOf(i.status).tone]"
                :aria-label="`Status: ${statusOf(i.status).label}, ${i.ref || i.title}`"
              >
                <Icon :name="statusOf(i.status).icon" :size="15" />{{ statusOf(i.status).label }}
              </button>
            </Menu>
            <span v-else :class="['mt-px md:-ml-1.5 inline-flex h-6 w-[7.875rem] shrink-0 items-center gap-1.5 px-1.5 text-xs font-medium', statusOf(i.status).tone]">
              <Icon :name="statusOf(i.status).icon" :size="15" />{{ statusOf(i.status).label }}
            </span>

            <div class="min-w-0 flex-1 max-md:col-span-2 max-md:row-start-2">
              <p class="text-sm leading-6 text-ink [overflow-wrap:anywhere]">
                <span v-if="i.ref" class="mr-2 font-mono text-[0.75rem] text-muted">{{ i.ref }}</span>{{ i.title }}
                <TextButton v-if="i.guidance" class="ml-1.5 align-middle" :aria-expanded="guidanceOpen.has(i.id)" @click.stop="toggleGuidance(i.id)">
                  {{ guidanceOpen.has(i.id) ? "Hide instructions" : "How to test" }}
                </TextButton>
              </p>
              <p v-if="guidanceOpen.has(i.id)" class="mt-1 max-w-prose whitespace-pre-line rounded-md bg-sunken px-3 py-2 text-sm leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{{ i.guidance }}</p>

              <div v-if="noteFor === i.id" :data-note="i.id" class="mt-1.5" @click.stop>
                <TextField v-model="noteText" aria-label="Note" placeholder="What you tested, how, and what you saw" @enter="saveNote(i)" @blur="saveNote(i)" @keydown.esc="noteFor = null" />
              </div>
              <component :is="canEdit ? 'button' : 'p'" v-else-if="i.note" :type="canEdit ? 'button' : undefined" :class="['mt-0.5 block whitespace-pre-line text-left text-sm text-muted [overflow-wrap:anywhere]', canEdit && 'cursor-text']" @click.stop="editNote(i)">{{ i.note }}</component>

              <NuxtLink v-if="i.finding" :to="`/engagements/${e.id}/findings/${i.finding.id}`" class="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-md border border-line bg-panel px-1.5 py-0.5 text-xs hover:bg-hover" @click.stop>
                <SeverityBadge :severity="i.finding.severity" variant="dot" short />
                <RefTag :value="i.finding.ref" />
                <span class="text-ink [overflow-wrap:anywhere] md:truncate">{{ i.finding.title }}</span>
              </NuxtLink>
            </div>

            <div v-if="canEdit" class="flex h-6 shrink-0 items-center gap-3 max-md:h-9 max-md:justify-end max-md:gap-2 max-md:[&>button]:min-h-9">
              <button v-if="!i.note && noteFor !== i.id" type="button" class="text-xs font-medium text-muted md:opacity-0 pointer-coarse:opacity-100 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100" :class="focused === i.id && 'opacity-100'" @click.stop="editNote(i)">Add note</button>
              <Popover v-if="!i.finding" :open="linkFor === i.id" placement="bottom-end" content-class="w-96 max-w-[calc(100vw-1rem)] p-2" @update:open="(v: boolean) => (linkFor = v ? i.id : null, v && loadFindings())">
                <button type="button" class="text-xs font-medium text-muted md:opacity-0 pointer-coarse:opacity-100 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100" :class="(focused === i.id || i.status === 'fail') && 'opacity-100'" @click.stop>Link finding</button>
                <template #content>
                  <EngFindingPicker :findings="findings" placeholder="Search this engagement's findings" empty="No findings match. Create the finding first, then link it." @pick="(id: string) => link(i, id)" />
                </template>
              </Popover>
              <button v-else type="button" class="text-xs font-medium text-muted md:opacity-0 pointer-coarse:opacity-100 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100" @click.stop="patch(i, { findingId: null })">Unlink</button>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <p v-if="data.items.length" class="hidden items-center gap-3 text-xs text-faint md:flex">
      <span class="inline-flex items-center gap-1"><Kbd shortcut="J" /><Kbd shortcut="K" /> move</span>
      <template v-if="canEdit">
        <span class="inline-flex items-center gap-1"><Kbd shortcut="1" />–<Kbd shortcut="5" /> set status</span>
        <span class="inline-flex items-center gap-1"><Kbd shortcut="N" /> note</span>
      </template>
      <span class="inline-flex items-center gap-1"><Kbd shortcut="O" /> how to test</span>
    </p>

    <Dialog v-model:open="removeOpen" :title="`Remove ${removing?.name}?`" description="Its statuses and notes are deleted. Linked findings are kept." size="sm">
      <template #footer>
        <Button variant="ghost" @click="removing = null">Cancel</Button>
        <Button variant="danger" @click="removeChecklist">Remove checklist</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
