<script setup lang="ts">
import { Button, Checkbox, Dialog, EmptyState, Icon, Kbd, Sheet, Spinner, TextArea } from "@flawtrail/ui";
import { onKeyStroke } from "@vueuse/core";
import type { PickableFinding } from "~/components/engagement/EngFindingPicker.vue";
import type { AgentChange, FindingDetail } from "~/utils/finding-types";

// What agents and scanner imports proposed, waiting for a person: accept it
// as a finding (it gets its number), merge it into one the team already has,
// or dismiss it. Dismissed items stay so later imports don't propose them again.

interface Item {
  id: string;
  title: string;
  severity: string;
  source: string | null;
  sourceDetail: string;
  createdAt: string;
  duplicateOfId: string | null;
  system: { id: string; key: string; name: string } | null;
  createdBy: { id: string; name: string; kind: string } | null;
  evidenceCount: number;
  changedByAgent: AgentChange | null;
}

const { engagement: e, refresh: refreshEngagement } = useEngagement();
useHead({ title: () => `Triage: ${e.value.code}` });

const { data, refresh, pending } = await useFetch<{ items: Item[] }>(() => `/api/engagements/${e.value.id}/findings`, {
  key: `engagement-triage-${e.value.id}`,
  query: { state: "triage" },
  default: () => ({ items: [] }),
});
const items = computed(() => data.value.items);

// ── Selection: the item in the preview, and the ticked ones for bulk moves ──
const current = ref<string | null>(items.value[0]?.id ?? null);
const checked = ref<string[]>([]);
const index = computed(() => items.value.findIndex((i) => i.id === current.value));
watch(items, (list) => {
  checked.value = checked.value.filter((id) => list.some((i) => i.id === id));
  if (!list.some((i) => i.id === current.value)) current.value = list[Math.min(Math.max(index.value, 0), list.length - 1)]?.id ?? null;
});
const allChecked = computed({
  get: () => !!items.value.length && checked.value.length === items.value.length,
  set: (v: boolean) => (checked.value = v ? items.value.map((i) => i.id) : []),
});
function toggle(id: string, on: boolean) {
  checked.value = on ? [...checked.value, id] : checked.value.filter((x) => x !== id);
}

// ── The preview (cached, the next one fetched ahead) ──
const cache = new Map<string, FindingDetail>();
const detail = ref<FindingDetail | null>(null);
const loadingDetail = ref(false);
async function fetchDetail(id: string) {
  if (!cache.has(id)) cache.set(id, await $fetch<FindingDetail>(`/api/findings/${id}`));
  return cache.get(id)!;
}
async function show(id: string | null) {
  if (!id) return (detail.value = null);
  loadingDetail.value = !cache.has(id);
  try {
    const d = await fetchDetail(id);
    if (current.value === id) {
      detail.value = d;
      read.set(id, d.changedByAgent?.version ?? 0);
    }
    const next = items.value[index.value + 1];
    if (next) fetchDetail(next.id).catch(() => {});
  } catch (err) {
    toast.error("Couldn't open that finding", { description: errorMessage(err) });
  } finally {
    loadingDetail.value = false;
  }
}
watch(current, show);
// After mount, not during setup: the server renders no preview, so the first
// one (and its spinner) must not appear before hydration.
onMounted(() => void show(current.value));
async function restored() {
  if (!current.value) return;
  cache.delete(current.value);
  await Promise.all([show(current.value), refresh()]);
}
const mobilePreview = ref(false);
function select(id: string) {
  current.value = id;
  if (import.meta.client && window.matchMedia("(max-width: 1023px)").matches) mobilePreview.value = true;
}

// ── What an agent changed ──
// A decision goes along with the last change that was on the screen. The server refuses it
// when there is a newer one, and that is shown instead.
const read = new Map<string, number>();
const seen = (id: string) => read.get(id) ?? items.value.find((i) => i.id === id)?.changedByAgent?.version ?? 0;
const changesOpen = ref(false);
const since = ref<number | null>(null);
function showChanges(from = detail.value?.changedByAgent?.since) {
  since.value = from ?? null;
  changesOpen.value = true;
}
/** One after the other. Those that an agent changed in the meantime stay where they are. */
async function decide(ids: string[], decision: (id: string) => Promise<unknown>): Promise<{ done: string[]; changed: { id: string; since: number }[] }> {
  const done: string[] = [];
  const changed: { id: string; since: number }[] = [];
  for (const id of ids) {
    try {
      await decision(id);
      done.push(id);
    } catch (err) {
      const from = unreadSince(err);
      if (from === null) {
        toast.error("That didn't work", { description: errorMessage(err) });
        break;
      }
      changed.push({ id, since: from });
    }
  }
  return { done, changed };
}
async function sayChanged(changed: { id: string; since: number }[]) {
  if (!changed.length) return;
  const names = changed.map((c) => items.value.find((i) => i.id === c.id)?.title ?? "").filter(Boolean);
  if (changed.length === 1) toast.warning($t("findings.changes.unread"), { description: $t("findings.changes.readFirst") });
  else toast.warning($t("findings.changes.skipped", { count: changed.length }), { description: new Intl.ListFormat(appLocale()).format(names) });
  current.value = changed[0]!.id;
  await show(current.value);
  showChanges(changed[0]!.since);
}

// ── Decisions ──
const busy = ref(false);
const targets = () => (checked.value.length ? [...checked.value] : current.value ? [current.value] : []);
async function after(ids: string[]) {
  for (const id of ids) cache.delete(id);
  const before = index.value;
  await Promise.all([refresh(), refreshEngagement()]);
  current.value = items.value[Math.min(before, items.value.length - 1)]?.id ?? null;
  checked.value = [];
}

async function accept() {
  const ids = targets();
  if (!ids.length || busy.value) return;
  busy.value = true;
  const numbers: number[] = [];
  const { done, changed } = await decide(ids, async (id) => {
    const r = await api<{ number: number | null }>(`/api/findings/${id}/transition`, { method: "POST", quiet: true, body: { to: "draft", seen: seen(id) } });
    if (r.number) numbers.push(r.number);
  });
  const fref = (n: number) => `F-${String(n).padStart(2, "0")}`;
  const opened = `/engagements/${e.value.id}/findings/${done[0]}`;
  if (numbers.length === 1) toast.success(`Accepted as ${fref(numbers[0]!)}`, { description: "It is now a draft.", action: { label: "Open", onClick: () => navigateTo(opened) } });
  else if (numbers.length) toast.success(`Accepted ${numbers.length} findings`, { description: `${fref(numbers[0]!)} to ${fref(numbers[numbers.length - 1]!)} are drafts now.` });
  busy.value = false;
  if (!changed.length) mobilePreview.value = false;
  await after(ids);
  await sayChanged(changed);
}

const dismissOpen = ref(false);
const dismissNote = ref("");
const dismissIds = ref<string[]>([]);
function askDismiss() {
  dismissIds.value = targets();
  if (!dismissIds.value.length) return;
  dismissNote.value = "";
  dismissOpen.value = true;
}
async function dismiss() {
  if (busy.value) return;
  busy.value = true;
  const ids = dismissIds.value;
  const { done, changed } = await decide(ids, (id) => api(`/api/findings/${id}/transition`, { method: "POST", quiet: true, body: { to: "dismissed", seen: seen(id), ...(dismissNote.value.trim() ? { note: dismissNote.value.trim() } : {}) } }));
  if (done.length) toast.success(done.length === 1 ? "Dismissed" : `Dismissed ${done.length} findings`, { description: "Later imports won't add them again." });
  busy.value = false;
  dismissOpen.value = false;
  if (!changed.length) mobilePreview.value = false;
  await after(ids);
  await sayChanged(changed);
}

const mergeOpen = ref(false);
const mergeId = ref<string | null>(null);
const candidates = ref<PickableFinding[]>([]);
async function askMerge(into?: string) {
  if (!current.value) return;
  mergeId.value = current.value;
  if (into) return merge(into);
  mergeOpen.value = true;
  const r = await $fetch<{ items: (PickableFinding & { state: string; number: number | null })[] }>(`/api/engagements/${e.value.id}/findings`);
  candidates.value = r.items.filter((f) => f.id !== mergeId.value && f.state !== "dismissed").sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9));
}
async function merge(into: string) {
  const id = mergeId.value;
  if (!id || busy.value) return;
  busy.value = true;
  try {
    const { done, changed } = await decide([id], () => api(`/api/findings/${id}/merge`, { method: "POST", quiet: true, body: { into, seen: seen(id) } }));
    if (!done.length) {
      mergeOpen.value = false;
      return await sayChanged(changed);
    }
    const target = candidates.value.find((c) => c.id === into) ?? (detail.value?.duplicateOf?.id === into ? detail.value.duplicateOf : null);
    toast.success(`Merged into ${target?.ref ?? "the finding"}`, { description: "Its targets, evidence and references were added to that finding." });
    mergeOpen.value = false;
    mobilePreview.value = false;
    await after([id]);
  } finally {
    busy.value = false;
  }
}

const importing = ref(false);
// "Import scan…" in the palette lands here with ?import=1.
const route = useRoute();
onMounted(() => {
  if (route.query.import === undefined) return;
  importing.value = !!e.value.access.canImport;
  void useRouter().replace({ query: { ...route.query, import: undefined } });
});
async function imported() {
  await Promise.all([refresh(), refreshEngagement()]);
  if (!current.value) current.value = items.value[0]?.id ?? null;
}

// ── Keyboard ──
function move(d: number) {
  if (!items.value.length) return;
  const i = Math.max(0, Math.min(items.value.length - 1, index.value + d));
  current.value = items.value[i]!.id;
  nextTick(() => document.querySelector(`[data-triage="${current.value}"]`)?.scrollIntoView({ block: "nearest" }));
}
onKeyStroke(true, (ev) => {
  if (keyTaken(ev) || !e.value.access.canWrite) return;
  const k = ev.key;
  if (k === "j" || k === "ArrowDown") move(1);
  else if (k === "k" || k === "ArrowUp") move(-1);
  else if (k === "a") accept();
  else if (k === "d") askDismiss();
  else if (k === "m" && !checked.value.length) askMerge();
  else if (k === "x" && current.value) toggle(current.value, !checked.value.includes(current.value));
  // On a button or a link, Enter is for that.
  else if (k === "Enter" && current.value && !(ev.target as HTMLElement | null)?.closest?.("a, button")) navigateTo(`/engagements/${e.value.id}/findings/${current.value}`);
  else return;
  ev.preventDefault();
});
</script>

<template>
  <div class="flex h-full flex-col">
    <!-- Toolbar -->
    <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-2.5 lg:px-6">
      <template v-if="checked.length">
        <Checkbox v-model="allChecked" aria-label="Select all" />
        <span class="text-sm font-medium text-ink">{{ checked.length }} selected</span>
        <Button size="sm" variant="primary" icon="check" :loading="busy" @click="accept">Accept {{ checked.length }}</Button>
        <Button size="sm" variant="secondary" icon="circle-slash" :disabled="busy" @click="askDismiss">Dismiss {{ checked.length }}</Button>
        <Button size="sm" variant="ghost" @click="checked = []">Clear</Button>
      </template>
      <template v-else>
        <Checkbox v-if="items.length && e.access.canWrite" v-model="allChecked" aria-label="Select all" />
        <p class="min-w-0 text-sm text-muted max-sm:flex-1">
          <template v-if="items.length">
            <span class="font-medium text-ink">{{ plural(items.length, "finding") }}</span> from agents and scans. Accept real findings, merge duplicates and dismiss the rest.
          </template>
          <template v-else>Nothing to triage.</template>
        </p>
      </template>
      <Button v-if="e.access.canImport" size="sm" variant="secondary" icon="file-input" class="ml-auto" @click="importing = true">Import scan</Button>
    </div>

    <div v-if="items.length" class="flex min-h-0 flex-1">
      <!-- The queue -->
      <ul class="sk-scroll w-full shrink-0 overflow-y-auto border-line lg:w-[380px] lg:border-r xl:w-[420px]" role="listbox" aria-label="Triage queue" :aria-busy="pending">
        <li
          v-for="i in items"
          :key="i.id"
          :data-triage="i.id"
          role="option"
          :aria-selected="i.id === current"
          class="group relative flex cursor-pointer gap-3 border-b border-line px-4 py-3 hover:bg-hover aria-selected:bg-active"
          @click="select(i.id)"
        >
          <span v-if="i.id === current" class="absolute inset-y-0 left-0 hidden w-0.5 bg-accent lg:block" aria-hidden="true" />
          <div v-if="e.access.canWrite" class="pt-0.5" @click.stop>
            <Checkbox :model-value="checked.includes(i.id)" :aria-label="`Select ${i.title}`" @update:model-value="(v: boolean) => toggle(i.id, v)" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="line-clamp-2 text-sm leading-snug text-ink">{{ i.title }}</p>
            <p class="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted">
              <SeverityBadge :severity="i.severity" variant="dot" />
              <span class="inline-flex min-w-0 items-center gap-1 max-sm:order-last max-sm:w-full">
                <Icon :name="i.source === 'agent' ? 'bot' : 'file-input'" :size="12" class="shrink-0" />
                <span class="max-sm:[overflow-wrap:anywhere] sm:truncate" :class="i.source === 'import' && 'font-mono text-[0.6875rem]'">{{ i.sourceDetail || i.createdBy?.name }}</span>
              </span>
              <span v-if="i.system" class="shrink-0 font-mono text-[0.6875rem] text-ink-2">{{ i.system.key }}</span>
              <span class="ml-auto shrink-0 tabular-nums text-faint">{{ timeAgo(i.createdAt) }}</span>
            </p>
            <p v-if="i.changedByAgent" class="mt-1 flex items-center gap-1 text-xs text-ink-2"><Icon name="bot" :size="12" class="shrink-0" /><span class="truncate">{{ changedBy(i.changedByAgent) }}</span></p>
            <p v-if="i.duplicateOfId" class="mt-1 inline-flex items-center gap-1 text-xs font-medium text-warning"><Icon name="copy" :size="12" />Possible duplicate</p>
          </div>
        </li>
      </ul>

      <!-- The preview -->
      <section class="sk-scroll hidden min-w-0 flex-1 overflow-y-auto bg-panel lg:block" aria-label="Selected finding">
        <EngTriagePreview v-if="detail" :detail="detail" :engagement-id="e.id" :busy="busy" :ticked="!!checked.length" keys @accept="accept" @dismiss="askDismiss" @merge="askMerge" @changes="showChanges()" />
        <div v-else-if="loadingDetail" class="grid h-40 place-items-center"><Spinner /></div>
        <p class="hidden px-7 pb-6 text-xs text-faint lg:flex lg:items-center lg:gap-3">
          <span class="inline-flex items-center gap-1"><Kbd shortcut="J" /><Kbd shortcut="K" /> move</span>
          <span class="inline-flex items-center gap-1"><Kbd shortcut="X" /> select</span>
          <span class="inline-flex items-center gap-1"><Kbd shortcut="Enter" /> open</span>
        </p>
      </section>
    </div>

    <EmptyState
      v-else
      icon="inbox"
      title="Nothing to triage"
      description="Findings from agents and scan imports are shown here first. Accept the real ones, merge duplicates and dismiss the rest."
      class="flex-1"
    >
      <Button v-if="e.access.canImport" variant="secondary" icon="file-input" @click="importing = true">Import scan</Button>
      <LinkButton :to="`/engagements/${e.id}/findings`" variant="ghost">Go to findings</LinkButton>
    </EmptyState>

    <!-- Small screens: the preview slides up -->
    <Sheet v-model:open="mobilePreview" side="bottom" :title="detail?.title">
      <div class="sk-scroll max-h-[75vh] overflow-y-auto">
        <EngTriagePreview v-if="detail" :detail="detail" :engagement-id="e.id" :busy="busy" @accept="accept" @dismiss="askDismiss" @merge="askMerge" @changes="showChanges()" />
      </div>
    </Sheet>

    <Dialog v-model:open="dismissOpen" :title="dismissIds.length > 1 ? `Dismiss ${dismissIds.length} findings` : 'Dismiss this finding'" description="Dismissed findings are kept in the engagement, so later imports don't add the same issue again." size="sm">
      <TextArea v-model="dismissNote" label="Reason (optional)" placeholder="e.g. Accepted design, or a false positive: the header is set by the load balancer." :rows="3" autofocus @keydown.meta.enter="dismiss" @keydown.ctrl.enter="dismiss" />
      <template #footer>
        <Button variant="ghost" @click="dismissOpen = false">Cancel</Button>
        <Button variant="primary" :loading="busy" @click="dismiss">Dismiss</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="mergeOpen" title="Merge into another finding" description="Its targets, evidence and references are added to the finding you choose, and this one is dismissed as a duplicate." size="md">
      <EngFindingPicker :findings="candidates" placeholder="Search by title or ID" empty="No other findings to merge into." @pick="merge" />
    </Dialog>

    <FindingVersionSheet v-if="detail" v-model:open="changesOpen" :finding="detail" :since="since" @restored="restored" />
    <EngImportDialog v-model:open="importing" :engagement-id="e.id" :plugins="!e.pluginsExcluded" @imported="imported" />
  </div>
</template>
