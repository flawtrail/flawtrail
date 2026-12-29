<script setup lang="ts">
import { Badge, Button, EmptyState, Icon, Kbd, Menu, Segmented, Select, TextArea, TextButton } from "@flawtrail/ui";

// The notes in the journal: what was tested, found or ruled out, in order.
// Testers write notes; agents log their runs through the API; imports leave
// a record of what came in. With `leads` it is only what is still worth a look,
// or what came of that.

const props = defineProps<{ leads?: boolean }>();

interface Note {
  id: string;
  kind: "note" | "agent_log" | "import" | "lead";
  body: string;
  createdAt: string;
  /** Of a lead. */
  doneAt: string | null;
  outcome: string;
  /** An import that added and changed nothing. */
  empty: boolean;
  author: { id: string; name: string; kind: string } | null;
  finding: { id: string; ref: string | null; title: string } | null;
}

const { engagement: e, refresh: refreshEngagement } = useEngagement();
const { user } = useMe();

type Kind = "all" | Note["kind"];
const kind = ref<Kind>("all");
const state = ref<"open" | "done">("open");
const query = computed(() => (props.leads ? { state: state.value } : { kind: kind.value === "all" ? undefined : kind.value }));
const { data, error, refresh, pending } = canFail(await useFetch<{ items: Note[]; more: boolean }>(() => `/api/engagements/${e.value.id}/notes`, {
  key: `engagement-${props.leads ? "leads" : "journal"}-${e.value.id}`,
  query,
  default: () => ({ items: [], more: false }),
}));

// Older entries, a hundred at a time.
const older = ref<Note[]>([]);
const moreOlder = ref<boolean | null>(null);
watch(query, () => {
  older.value = [];
  moreOlder.value = null;
});
const entries = computed(() => [...data.value.items, ...older.value]);
const hasMore = computed(() => moreOlder.value ?? data.value.more);
const loadingOlder = ref(false);
async function loadOlder() {
  const last = entries.value[entries.value.length - 1];
  if (!last) return;
  loadingOlder.value = true;
  try {
    const r = await $fetch<{ items: Note[]; more: boolean }>(`/api/engagements/${e.value.id}/notes`, { query: { ...query.value, before: last.createdAt } });
    older.value = [...older.value, ...r.items];
    moreOlder.value = r.more;
  } finally {
    loadingOlder.value = false;
  }
}

const days = computed(() => {
  const out: { key: string; label: string; items: Note[] }[] = [];
  for (const n of entries.value) {
    const k = dayKey(n.createdAt);
    let d = out.find((x) => x.key === k);
    if (!d) out.push((d = { key: k, label: dayLabel(n.createdAt), items: [] }));
    d.items.push(n);
  }
  return out;
});
function dayLabel(iso: string) {
  const d = daysFrom(iso);
  if (d === 0) return "Today";
  if (d === -1) return "Yesterday";
  return formatDate(iso, { weekday: "long", day: "numeric", month: "long", ...(dayKey(iso).slice(0, 4) !== dayKey(new Date()).slice(0, 4) ? { year: "numeric" } : {}) });
}

// ── Writing ──
const body = ref("");
const findingId = ref<string>("none");
const posting = ref(false);
const findingOptions = await useFindingOptions();
async function post() {
  if (!body.value.trim() || posting.value) return;
  posting.value = true;
  try {
    await api(`/api/engagements/${e.value.id}/notes`, { method: "POST", body: props.leads ? { kind: "lead", body: body.value } : { body: body.value, findingId: findingId.value === "none" ? null : findingId.value } });
    body.value = "";
    findingId.value = "none";
    if (props.leads) {
      state.value = "open";
      await leadsChanged();
    } else if (kind.value !== "all" && kind.value !== "note") kind.value = "all";
    else await refresh();
  } finally {
    posting.value = false;
  }
}

// ── Leads ──
/** The one a finding is made of. */
const lead = ref<Note | null>(null);
const creating = ref<"blank" | null>(null);
async function leadsChanged() {
  older.value = [];
  moreOlder.value = null;
  // The tab says how many are open.
  await Promise.all([refresh(), refreshEngagement()]);
}

async function remove(n: Note) {
  await api(`/api/notes/${n.id}`, { method: "DELETE" });
  older.value = older.value.filter((x) => x.id !== n.id);
  toast.success(`${NAMES[n.kind]} removed`);
  await (n.kind === "lead" ? leadsChanged() : refresh());
}
const canDelete = (n: Note) => e.value.access.canManage || (n.empty && e.value.access.canWrite) || ((n.kind === "note" || n.kind === "lead") && n.author?.id === user.value?.id);

// Long agent logs fold.
const unfolded = ref(new Set<string>());
const long = (n: Note) => n.body.length > 700 || n.body.split("\n").length > 10;
function unfold(id: string) {
  unfolded.value = new Set([...unfolded.value, id]);
}
const NAMES = { note: "Note", agent_log: "Agent log", import: "Import", lead: "Lead" } as const;
</script>

<template>
  <div>
    <form v-if="e.access.canWrite" class="mb-8 flex flex-col gap-2" @submit.prevent="post">
      <TextArea
        v-model="body"
        :rows="3"
        autosize
        :placeholder="leads ? 'What should be looked into? Include where it is and why.' : 'What did you test, find or rule out? Include hosts, accounts and payloads.'"
        :aria-label="leads ? 'New lead' : 'New journal note'"
        @keydown.meta.enter.prevent="post"
        @keydown.ctrl.enter.prevent="post"
      />
      <div class="flex flex-wrap items-center gap-2">
        <Select v-if="!leads" v-model="findingId" :options="findingOptions" size="xs" class="w-full sm:w-72" aria-label="Link to a finding" />
        <span class="ml-auto hidden items-center gap-1 text-xs text-faint sm:inline-flex"><Kbd shortcut="Mod+Enter" /> to add</span>
        <Button type="submit" class="max-sm:ml-auto" variant="primary" size="sm" :loading="posting" :disabled="!body.trim()">{{ leads ? "Add lead" : "Add note" }}</Button>
      </div>
    </form>

    <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-sm font-semibold text-ink">{{ leads ? "Leads" : "Notes" }}</h2>
      <Segmented v-if="leads" v-model="state" size="xs" aria-label="Leads to show" :options="[{ value: 'open', label: 'Open' }, { value: 'done', label: 'Done' }]" />
      <Segmented
        v-else
        v-model="kind"
        class="max-sm:w-full max-sm:[&_[data-part=item]]:px-1"
        size="xs"
        aria-label="Entries to show"
        :options="[
          { value: 'all', label: 'Everything' },
          { value: 'note', label: 'Notes' },
          { value: 'lead', label: 'Leads' },
          { value: 'agent_log', label: 'Agent logs' },
          { value: 'import', label: 'Imports' },
        ]"
      />
    </div>

    <div v-if="days.length" :class="['transition-opacity', pending && 'opacity-60']">
      <section v-for="d in days" :key="d.key" class="mb-6" :aria-label="d.label">
        <h3 class="sticky top-0 z-10 -mx-1 mb-2 bg-bg/95 px-1 py-1 text-xs font-medium text-muted backdrop-blur-sm">{{ d.label }}</h3>
        <ol class="sk-below-heading flex flex-col">
          <li v-for="n in d.items" :key="n.id" class="group flex gap-3 border-b border-line py-3 last:border-b-0">
            <span v-if="n.kind === 'import'" class="grid size-6 shrink-0 place-items-center rounded-full bg-hover text-muted"><Icon name="file-input" :size="13" /></span>
            <PersonAvatar v-else :person="n.author ?? { name: '?' }" :size="24" />
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span class="font-medium text-ink">{{ n.author?.name ?? "Someone" }}</span>
                <Badge v-if="n.kind !== 'note' && !leads" :tone="n.kind === 'agent_log' ? 'accent' : n.kind === 'lead' && !n.doneAt ? 'warning' : 'muted'">{{ NAMES[n.kind] }}</Badge>
                <time class="text-xs tabular-nums text-faint" :datetime="n.createdAt" :title="fullDate(n.createdAt)">{{ formatTime(n.createdAt) }}</time>
                <NuxtLink v-if="n.finding" :to="`/engagements/${e.id}/findings/${n.finding.id}`" class="inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-muted hover:text-ink">
                  <Icon name="bug" :size="12" /><RefTag :value="n.finding.ref" /><span class="truncate">{{ n.finding.title }}</span>
                </NuxtLink>
                <Menu v-if="canDelete(n)" :items="[{ label: `Remove ${NAMES[n.kind].toLowerCase()}`, icon: 'trash-2', danger: true, onSelect: () => remove(n) }]" placement="bottom-end">
                  <Button variant="ghost" size="xs" icon="ellipsis" square class="ml-auto sm:opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100" :aria-label="`Actions for this ${NAMES[n.kind].toLowerCase()}`" />
                </Menu>
              </p>
              <p :class="['mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-2 [overflow-wrap:anywhere]', long(n) && !unfolded.has(n.id) && 'line-clamp-6']">{{ n.body }}</p>
              <TextButton v-if="long(n) && !unfolded.has(n.id)" class="mt-1" @click="unfold(n.id)">Show the whole {{ NAMES[n.kind].toLowerCase() }}</TextButton>
              <EngLead v-if="n.kind === 'lead'" :lead="n" :editable="e.access.canWrite" @changed="leadsChanged" @finding="(lead = n), (creating = 'blank')" />
            </div>
          </li>
        </ol>
      </section>
      <div v-if="hasMore" class="flex justify-center">
        <Button variant="secondary" size="sm" :loading="loadingOlder" @click="loadOlder">Show older entries</Button>
      </div>
    </div>

    <LoadFailed v-else-if="error" :title="leads ? `Couldn't load the leads` : `Couldn't load the notes`" :again="refresh" compact />
    <EmptyState
      v-else-if="leads || kind === 'lead'"
      icon="lightbulb"
      :title="leads && state === 'done' ? 'No leads are done yet' : 'No open leads'"
      description="A lead is something that is worth a look and isn't a finding yet. Everybody on the team sees which ones are open, and agents can add them too. They are never in the report."
      compact
    />
    <EmptyState
      v-else
      icon="notebook-pen"
      :title="kind === 'all' ? 'No journal entries yet' : kind === 'note' ? 'No notes yet' : kind === 'agent_log' ? 'No agent logs' : 'No imports yet'"
      :description="kind === 'agent_log' ? 'Agents on the team log their work here through the API.' : kind === 'import' ? 'Scan imports from the Triage tab are listed here.' : 'Write down what you tested, found and ruled out, for the reviewer and the next tester.'"
      compact
    />

    <EngNewFindingDialog v-if="e.access.canWrite" v-model:mode="creating" :engagement-id="e.id" :systems="e.systems" :lead="lead" />
  </div>
</template>
