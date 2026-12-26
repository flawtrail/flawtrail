<script setup lang="ts">
import { Badge, Button, EmptyState, Icon, Kbd, Menu, Segmented, Select, TextArea, TextButton } from "@flawtrail/ui";

// The engagement journal: what was tested, found or ruled out, in order.
// Testers write notes; agents log their runs through the API; imports leave
// a record of what came in.

interface Note {
  id: string;
  kind: "note" | "agent_log" | "import";
  body: string;
  createdAt: string;
  author: { id: string; name: string; kind: string } | null;
  finding: { id: string; ref: string | null; title: string } | null;
}

const { engagement: e } = useEngagement();
const { user } = useMe();
useHead({ title: () => `Journal: ${e.value.code}` });

type Kind = "all" | "note" | "agent_log" | "import";
const kind = ref<Kind>("all");
const { data, refresh, pending } = await useFetch<{ items: Note[]; more: boolean }>(() => `/api/engagements/${e.value.id}/notes`, {
  key: `engagement-journal-${e.value.id}`,
  query: computed(() => ({ kind: kind.value === "all" ? undefined : kind.value })),
  default: () => ({ items: [], more: false }),
});

// Older entries, a hundred at a time.
const older = ref<Note[]>([]);
const moreOlder = ref<boolean | null>(null);
watch(kind, () => {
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
    const r = await $fetch<{ items: Note[]; more: boolean }>(`/api/engagements/${e.value.id}/notes`, { query: { kind: kind.value === "all" ? undefined : kind.value, before: last.createdAt } });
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
const { data: findingList } = await useFetch<{ items: { id: string; ref: string | null; title: string; state: string | null }[] }>(() => `/api/engagements/${e.value.id}/findings`, {
  key: `engagement-journal-findings-${e.value.id}`,
  default: () => ({ items: [] }),
  lazy: true,
  server: false,
  immediate: e.value.access.canWrite,
});
const findingOptions = computed(() => [
  { value: "none", label: "Not about one finding" },
  ...findingList.value.items.filter((f) => f.state !== "dismissed").map((f) => ({ value: f.id, label: f.ref ? `${f.ref}  ${f.title}` : f.title })),
]);
async function post() {
  if (!body.value.trim() || posting.value) return;
  posting.value = true;
  try {
    await api(`/api/engagements/${e.value.id}/notes`, { method: "POST", body: { body: body.value, findingId: findingId.value === "none" ? null : findingId.value } });
    body.value = "";
    findingId.value = "none";
    if (kind.value !== "all" && kind.value !== "note") kind.value = "all";
    else await refresh();
  } finally {
    posting.value = false;
  }
}

async function remove(n: Note) {
  await api(`/api/notes/${n.id}`, { method: "DELETE" });
  older.value = older.value.filter((x) => x.id !== n.id);
  toast.success(n.kind === "note" ? "Note deleted" : "Entry deleted");
  await refresh();
}
const canDelete = (n: Note) => e.value.access.canManage || (n.kind === "note" && n.author?.id === user.value?.id);

// Long agent logs fold.
const unfolded = ref(new Set<string>());
const long = (n: Note) => n.body.length > 700 || n.body.split("\n").length > 10;
function unfold(id: string) {
  unfolded.value = new Set([...unfolded.value, id]);
}
const KIND_LABEL = { note: "Note", agent_log: "Agent log", import: "Import" } as const;
</script>

<template>
  <PageBody width="md">
    <form v-if="e.access.canWrite" class="mb-8 flex flex-col gap-2" @submit.prevent="post">
      <TextArea
        v-model="body"
        :rows="3"
        autosize
        placeholder="What did you test, find or rule out? Hosts, accounts and payloads help the next person."
        aria-label="New journal note"
        @keydown.meta.enter.prevent="post"
        @keydown.ctrl.enter.prevent="post"
      />
      <div class="flex flex-wrap items-center gap-2">
        <Select v-model="findingId" :options="findingOptions" size="xs" class="w-full sm:w-72" aria-label="About a finding" />
        <span class="ml-auto hidden items-center gap-1 text-xs text-faint sm:inline-flex"><Kbd shortcut="Mod+Enter" /> to add</span>
        <Button type="submit" class="ml-auto" variant="primary" size="sm" :loading="posting" :disabled="!body.trim()">Add note</Button>
      </div>
    </form>

    <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-sm font-semibold text-ink">Journal</h2>
      <Segmented
        v-model="kind"
        class="max-sm:w-full max-sm:[&_[data-part=item]]:px-1"
        size="xs"
        :options="[
          { value: 'all', label: 'Everything' },
          { value: 'note', label: 'Notes' },
          { value: 'agent_log', label: 'Agent logs' },
          { value: 'import', label: 'Imports' },
        ]"
      />
    </div>

    <div v-if="days.length" :class="['transition-opacity', pending && 'opacity-60']">
      <section v-for="d in days" :key="d.key" class="mb-6" :aria-label="d.label">
        <h3 class="sticky top-0 z-10 -mx-1 mb-2 bg-bg/95 px-1 py-1 text-xs font-medium text-muted backdrop-blur-sm">{{ d.label }}</h3>
        <ol class="flex flex-col">
          <li v-for="n in d.items" :key="n.id" class="group flex gap-3 border-b border-line py-3 last:border-b-0">
            <span v-if="n.kind === 'import'" class="grid size-6 shrink-0 place-items-center rounded-full bg-hover text-muted"><Icon name="file-input" :size="13" /></span>
            <PersonAvatar v-else :person="n.author ?? { name: '?' }" :size="24" />
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span class="font-medium text-ink">{{ n.author?.name ?? "Someone" }}</span>
                <Badge v-if="n.kind !== 'note'" :tone="n.kind === 'agent_log' ? 'accent' : 'muted'">{{ KIND_LABEL[n.kind] }}</Badge>
                <time class="text-xs tabular-nums text-faint" :datetime="n.createdAt" :title="fullDate(n.createdAt)">{{ formatTime(n.createdAt) }}</time>
                <NuxtLink v-if="n.finding" :to="`/engagements/${e.id}/findings/${n.finding.id}`" class="inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-muted hover:text-ink">
                  <Icon name="bug" :size="12" /><RefTag :value="n.finding.ref" /><span class="truncate">{{ n.finding.title }}</span>
                </NuxtLink>
                <Menu v-if="canDelete(n)" :items="[{ label: n.kind === 'note' ? 'Delete note' : 'Delete entry', icon: 'trash-2', danger: true, onSelect: () => remove(n) }]" placement="bottom-end">
                  <Button variant="ghost" size="xs" icon="ellipsis" square class="ml-auto sm:opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100" :aria-label="`Actions for this ${KIND_LABEL[n.kind].toLowerCase()}`" />
                </Menu>
              </p>
              <p :class="['mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-2 [overflow-wrap:anywhere]', long(n) && !unfolded.has(n.id) && 'line-clamp-6']">{{ n.body }}</p>
              <TextButton v-if="long(n) && !unfolded.has(n.id)" class="mt-1" @click="unfold(n.id)">Show the whole {{ n.kind === "agent_log" ? "log" : "note" }}</TextButton>
            </div>
          </li>
        </ol>
      </section>
      <div v-if="hasMore" class="flex justify-center">
        <Button variant="secondary" size="sm" :loading="loadingOlder" @click="loadOlder">Show older entries</Button>
      </div>
    </div>

    <EmptyState
      v-else
      icon="notebook-pen"
      :title="kind === 'all' ? 'The journal is empty' : kind === 'note' ? 'No notes yet' : kind === 'agent_log' ? 'No agent logs' : 'No imports yet'"
      :description="kind === 'agent_log' ? 'Agents on the team log their runs here through the API.' : kind === 'import' ? 'Scan imports from the triage tab leave a record here.' : 'Keep a running log of what you tested, what you found and what you ruled out. It helps the reviewer and the next tester.'"
      compact
    />
  </PageBody>
</template>
