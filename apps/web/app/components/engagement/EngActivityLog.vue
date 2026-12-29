<script setup lang="ts">
import { cleanEntry } from "@flawtrail/core";
import { Button, DatePicker, Dialog, EmptyState, Menu, Select, TextField } from "@flawtrail/ui";
import { useMounted, watchDebounced } from "@vueuse/core";
import type { InternalApi } from "nitropack/types";

// Who did what, from where, against what and when: what the team ran, by hand,
// with agents and with tools that send it here.
type Page = InternalApi["/api/engagements/:id/log"]["get"];

const { engagement: e } = useEngagement();
const base = computed(() => `/api/engagements/${e.value.id}/log`);
const canWrite = computed(() => e.value.access.canWrite);

const route = useRoute();
const router = useRouter();
const str = (v: unknown) => (typeof v === "string" ? v : "");
const filters = reactive({ q: str(route.query.q), who: str(route.query.who), target: str(route.query.target), from: str(route.query.from), to: str(route.query.to) });
const params = computed(() => Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) as Record<string, string>);
watch(params, (p) => void router.replace({ query: { view: "log", ...p } }));
const hasFilters = computed(() => Object.keys(params.value).length > 0);
/** What is typed counts when they pause. */
const typed = reactive({ q: filters.q, target: filters.target });
watchDebounced(typed, (t) => Object.assign(filters, { q: t.q.trim(), target: t.target.trim() }), { debounce: 300 });
function clear() {
  Object.assign(typed, { q: "", target: "" });
  Object.assign(filters, { q: "", who: "", target: "", from: "", to: "" });
}

// The address has days, and the list and the file the same moments for them.
const query = computed(() => {
  const q = { ...params.value };
  for (const key of ["from", "to"]) {
    const edge = q[key] && dayEdge(q[key]!, key === "from" ? "start" : "end");
    if (edge) q[key] = edge.toISOString();
  }
  return q;
});
const [log, all] = await Promise.all([
  // Deep, because an entry changes in place.
  useFetch<Page>(base, { key: `engagement-log-${e.value.id}`, query, deep: true }),
  useFetch<LogKnown>(() => `${base.value}/known`, { key: `engagement-log-known-${e.value.id}` }),
]);
const { data, pending, error, refresh } = canFail(log);
const { data: known, refresh: refreshKnown } = canFail(all);
const findings = await useFindingOptions();

const extra = ref<LogItem[]>([]);
const next = ref<string | null>(null);
watch(data, (d) => ((extra.value = []), (next.value = d?.next ?? null)), { immediate: true });
const entries = computed(() => [...(data.value?.items ?? []), ...extra.value]);
const loadingMore = ref(false);
async function more() {
  if (!next.value || pending.value || loadingMore.value) return;
  const applied = query.value;
  loadingMore.value = true;
  try {
    const p = await api<Page>(base.value, { query: { ...applied, after: next.value } });
    if (applied !== query.value) return;
    extra.value.push(...p.items);
    next.value = p.next;
  } finally {
    loadingMore.value = false;
  }
}
const again = () => Promise.all([refresh(), refreshKnown()]);

const days = computed(() => {
  const today = wallParts(new Date(clock().now).toISOString()).day;
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  const out: { key: string; label: string; items: LogItem[] }[] = [];
  for (const x of entries.value) {
    const key = wallParts(x.startedAt).day;
    if (out.at(-1)?.key !== key) {
      const label = key === today ? "Today" : key === yesterday ? "Yesterday" : formatDate(`${key}T00:00:00Z`, { weekday: "long", day: "numeric", month: "long", ...(key.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) });
      out.push({ key, label, items: [] });
    }
    out.at(-1)!.items.push(x);
  }
  return out;
});
const people = computed(() => [{ label: "Anyone", value: "" }, ...(known.value?.people ?? []).map((p) => ({ label: p, value: p }))]);

const adding = ref(false);
const form = ref<{ focus: () => void } | null>(null);
async function add() {
  adding.value = true;
  await nextTick();
  form.value?.focus();
}
const editing = ref<LogItem | null>(null);
const editorOpen = computed({ get: () => !!editing.value, set: (v) => void (v || (editing.value = null)) });
const asking = ref(false);
const importing = ref(false);

/** In place, so that a long list stays where it is. */
async function change(x: LogItem, changes: Partial<LogItem>, said: string) {
  await api(`/api/log/${x.id}`, { method: "PATCH", body: logBody(x, changes) });
  Object.assign(x, changes);
  toast.success(said);
}
const end = (x: LogItem) => change(x, { endedAt: new Date().toISOString() }, "Entry ended");
const clean = (x: LogItem) => change(x, cleanEntry(x).texts, "Secrets removed");
async function remove(x: LogItem) {
  await api(`/api/log/${x.id}`, { method: "DELETE" });
  toast.success("Entry deleted");
  await again();
}
async function changed() {
  editing.value = null;
  await again();
}

const mounted = useMounted();
const exportUrl = computed(() => {
  // On a first visit the server doesn't know the time zone of the chosen days.
  if (!mounted.value) return undefined;
  const s = new URLSearchParams(query.value).toString();
  return `${base.value}/export${s ? `?${s}` : ""}`;
});
const files = computed(() => [
  ...(canWrite.value ? [{ label: "Import from CSV", icon: "upload", onSelect: () => void (importing.value = true) }] : []),
  { label: hasFilters.value ? "Download filtered entries as CSV" : "Download as CSV", icon: "download", disabled: !entries.value.length, onSelect: () => downloadFile(exportUrl.value!) },
]);
</script>

<template>
  <div>
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <Button v-if="canWrite && !adding" variant="primary" size="sm" icon="plus" @click="add">Add entry</Button>
      <Button variant="secondary" size="sm" icon="search" @click="asking = true">Was this us?</Button>
      <Menu :items="files" placement="bottom-end"><Button variant="ghost" size="sm" icon="ellipsis" square class="ml-auto" aria-label="Import and download" /></Menu>
    </div>

    <div v-if="adding && known" class="sk-card mb-6 p-4"><EngLogForm ref="form" :engagement-id="e.id" :known="known" :findings="findings" @saved="again" @close="adding = false" /></div>

    <div v-if="known?.total || hasFilters" :class="['mb-2 grid grid-cols-2 items-center gap-2', hasFilters ? '@2xl/page:grid-cols-[1.3fr_1fr_1fr_1.2fr_auto]' : '@2xl/page:grid-cols-[1.3fr_1fr_1fr_1.2fr]']">
      <TextField v-model="typed.q" icon="search" placeholder="Search the log" aria-label="Search the log" class="max-@2xl/page:col-span-2" :maxlength="200" />
      <TextField v-model="typed.target" icon="target" placeholder="Any target" aria-label="Target" :maxlength="300" />
      <Select v-model="filters.who" :options="people" aria-label="Who" class="min-w-0" />
      <DatePicker v-model="filters.from" v-model:end="filters.to" range presets aria-label="Days" placeholder="All days" class="max-@2xl/page:col-span-2" />
      <Button v-if="hasFilters" size="sm" variant="ghost" icon="x" class="justify-self-start" @click="clear">Clear</Button>
    </div>

    <p v-if="error?.statusCode === 400" class="text-sm text-danger" role="alert">{{ errorMessage(error, "Couldn't load the log. Check the filters and try again.") }}</p>
    <LoadFailed v-else-if="error" title="Couldn't load the log" :again="refresh" compact />

    <div v-if="days.length" :class="['transition-opacity', pending && 'opacity-60']">
      <section v-for="(d, i) in days" :key="d.key" class="mb-5" :aria-label="d.label">
        <div class="sticky top-0 z-10 -mx-1 flex items-baseline justify-between gap-3 border-b border-line bg-bg/95 px-3 py-2 backdrop-blur-sm">
          <h3 class="text-xs font-medium text-ink-2">{{ d.label }}</h3>
          <span v-if="i === 0" class="text-xs text-faint">Times in {{ myZone().replaceAll("_", " ") }}</span>
        </div>
        <ol class="sk-below-heading divide-y divide-line/60">
          <li v-for="x in d.items" :key="x.id">
            <EngLogEntry :entry="x" :engagement-id="e.id" @edit="editing = x" @remove="remove(x)" @end="end(x)" @clean="clean(x)" />
          </li>
        </ol>
      </section>
      <div v-if="next" class="flex justify-center"><Button variant="secondary" size="sm" :loading="loadingMore" @click="more">Show older entries</Button></div>
    </div>
    <EmptyState
      v-else-if="data && !pending"
      icon="scroll-text"
      compact
      :title="hasFilters ? 'No matching entries' : 'No entries yet'"
      :description="hasFilters ? 'Try a different search or a longer period.' : 'Log what you run against the targets, when and from where, so you can answer when the customer asks whether an alert was you. Agents and tools can also log through the API.'"
    >
      <Button v-if="hasFilters" size="sm" variant="secondary" @click="clear">Clear filters</Button>
    </EmptyState>

    <EngLogAround v-model:open="asking" :engagement-id="e.id" />
    <EngLogImport v-model:open="importing" :engagement-id="e.id" :can-write="canWrite" @changed="again" />
    <Dialog v-model:open="editorOpen" title="Edit entry" size="lg">
      <EngLogForm v-if="editing && known" :engagement-id="e.id" :entry="editing" :known="known" :findings="findings" @saved="changed" @close="editing = null" />
    </Dialog>
  </div>
</template>
