<script setup lang="ts">
import { Button, Checkbox, Dialog, EmptyState, Icon, Kbd, Sheet, Spinner, TextArea } from "@flawtrail/ui";
import { onKeyStroke } from "@vueuse/core";
import type { TriageDetail } from "~/components/engagement/EngTriagePreview.vue";
import type { PickableFinding } from "~/components/engagement/EngFindingPicker.vue";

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
const cache = new Map<string, TriageDetail>();
const detail = ref<TriageDetail | null>(null);
const loadingDetail = ref(false);
async function fetchDetail(id: string) {
  if (!cache.has(id)) cache.set(id, await $fetch<TriageDetail>(`/api/findings/${id}`));
  return cache.get(id)!;
}
async function show(id: string | null) {
  if (!id) return (detail.value = null);
  loadingDetail.value = !cache.has(id);
  try {
    const d = await fetchDetail(id);
    if (current.value === id) detail.value = d;
    const next = items.value[index.value + 1];
    if (next) fetchDetail(next.id).catch(() => {});
  } catch (err) {
    toast.error("Couldn't open that result", { description: errorMessage(err) });
  } finally {
    loadingDetail.value = false;
  }
}
watch(current, show);
// After mount, not during setup: the server renders no preview, so the first
// one (and its spinner) must not appear before hydration.
onMounted(() => void show(current.value));
const mobilePreview = ref(false);
function select(id: string) {
  current.value = id;
  if (import.meta.client && window.matchMedia("(max-width: 1023px)").matches) mobilePreview.value = true;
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
  try {
    for (const id of ids) {
      const r = await api<{ number: number | null }>(`/api/findings/${id}/transition`, { method: "POST", body: { to: "draft" } });
      if (r.number) numbers.push(r.number);
    }
  } finally {
    const fref = (n: number) => `F-${String(n).padStart(2, "0")}`;
    const opened = `/engagements/${e.value.id}/findings/${ids[0]}`;
    if (numbers.length === 1) toast.success(`Accepted as ${fref(numbers[0]!)}`, { description: "It's a draft now, ready to write up.", action: { label: "Open", onClick: () => navigateTo(opened) } });
    else if (numbers.length) toast.success(`Accepted ${numbers.length} results`, { description: `${fref(numbers[0]!)} to ${fref(numbers[numbers.length - 1]!)} are drafts now.` });
    busy.value = false;
    mobilePreview.value = false;
    await after(ids);
  }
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
  let done = 0;
  try {
    for (const id of ids) {
      await api(`/api/findings/${id}/transition`, { method: "POST", body: { to: "dismissed", ...(dismissNote.value.trim() ? { note: dismissNote.value.trim() } : {}) } });
      done++;
    }
  } finally {
    if (done) toast.success(done === 1 ? "Dismissed" : `Dismissed ${done} results`, { description: "Later imports won't propose them again." });
    busy.value = false;
    dismissOpen.value = false;
    mobilePreview.value = false;
    await after(ids);
  }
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
    await api(`/api/findings/${id}/merge`, { method: "POST", body: { into } });
    const target = candidates.value.find((c) => c.id === into) ?? (detail.value?.duplicateOf?.id === into ? detail.value.duplicateOf : null);
    toast.success(`Merged into ${target?.ref ?? "the finding"}`, { description: "Its targets, evidence and references moved over." });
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
            <span class="font-medium text-ink">{{ plural(items.length, "result") }}</span> from agents and scans. Accept what's real, merge repeats, dismiss the rest.
          </template>
          <template v-else>Nothing waiting.</template>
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
            <p v-if="i.duplicateOfId" class="mt-1 inline-flex items-center gap-1 text-xs font-medium text-warning"><Icon name="copy" :size="12" />Possible duplicate</p>
          </div>
        </li>
      </ul>

      <!-- The preview -->
      <section class="sk-scroll hidden min-w-0 flex-1 overflow-y-auto bg-panel lg:block" aria-label="Selected result">
        <EngTriagePreview v-if="detail" :detail="detail" :engagement-id="e.id" :busy="busy" :ticked="!!checked.length" keys @accept="accept" @dismiss="askDismiss" @merge="askMerge" />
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
      description="When an agent submits a finding or someone imports a scan, the results land here. A person accepts what's real, merges repeats into existing findings and dismisses the rest."
      class="flex-1"
    >
      <Button v-if="e.access.canImport" variant="secondary" icon="file-input" @click="importing = true">Import scan</Button>
      <LinkButton :to="`/engagements/${e.id}/findings`" variant="ghost">Go to findings</LinkButton>
    </EmptyState>

    <!-- Small screens: the preview slides up -->
    <Sheet v-model:open="mobilePreview" side="bottom" :title="detail?.title">
      <div class="sk-scroll max-h-[75vh] overflow-y-auto">
        <EngTriagePreview v-if="detail" :detail="detail" :engagement-id="e.id" :busy="busy" @accept="accept" @dismiss="askDismiss" @merge="askMerge" />
      </div>
    </Sheet>

    <Dialog v-model:open="dismissOpen" :title="dismissIds.length > 1 ? `Dismiss ${dismissIds.length} results` : 'Dismiss this result'" description="Dismissed results stay in the engagement, so the same issue isn't proposed again by a later import." size="sm">
      <TextArea v-model="dismissNote" label="Why (optional)" placeholder="e.g. Accepted design, or a false positive: the header is set by the load balancer." :rows="3" autofocus @keydown.meta.enter="dismiss" @keydown.ctrl.enter="dismiss" />
      <template #footer>
        <Button variant="ghost" @click="dismissOpen = false">Cancel</Button>
        <Button variant="primary" :loading="busy" @click="dismiss">Dismiss</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="mergeOpen" title="Merge into another finding" description="Its targets, evidence and references move to the finding you choose, and this result is dismissed as a duplicate." size="md">
      <EngFindingPicker :findings="candidates" placeholder="Search by title or ID" empty="No other finding to merge into." @pick="merge" />
    </Dialog>

    <EngImportDialog v-model:open="importing" :engagement-id="e.id" :plugins="!e.pluginsExcluded" @imported="imported" />
  </div>
</template>
