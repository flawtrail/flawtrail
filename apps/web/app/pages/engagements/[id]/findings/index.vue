<script setup lang="ts">
import { FINDING_STATE_META, REMEDIATION_META, SEVERITIES, SEVERITY_META, cvssShift, severityFromScore, type FindingState, type RemediationStatus, type Severity } from "@flawtrail/core";
import { Button, EmptyState, Icon, Kbd, Menu, Segmented, TextButton, TextField, Tooltip, type MenuEntry } from "@flawtrail/ui";
import { onKeyStroke, refDebounced } from "@vueuse/core";

// The engagement's findings. The team works them by QA state; owners follow
// what was released to them by remediation status. j/k to move, Enter to
// open, c to write a new one.

interface Item {
  id: string;
  number: number | null;
  ref: string | null;
  title: string;
  severity: string;
  cvssScore: number | null;
  state: string | null;
  status: string | null;
  source: string | null;
  sourceDetail: string;
  releasedAt: string | null;
  dueAt: string | null;
  overdue: boolean;
  updatedAt: string;
  duplicateOfId: string | null;
  system: { id: string; key: string; name: string } | null;
  assignee: { id: string; name: string } | null;
  fixers: Party[];
  createdBy: { id: string; name: string; kind: string } | null;
  evidenceCount: number;
  /** Null for owners: only the team is told. */
  todos: number | null;
}

const { engagement: e, refresh: refreshEngagement } = useEngagement();
const route = useRoute();
const router = useRouter();
const full = computed(() => e.value.access.view === "full");
useHead({ title: () => `Findings: ${e.value.code}` });

// ── Filters, kept in the address so links from the overview land filtered ──
const listOf = (v: unknown) => (typeof v === "string" && v ? v.split(",") : Array.isArray(v) ? (v as string[]).flatMap((x) => x.split(",")) : []);
const states = ref<string[]>(listOf(route.query.state));
const statuses = ref<string[]>(listOf(route.query.status));
const severities = ref<string[]>(listOf(route.query.severity));
const systems = ref<string[]>(listOf(route.query.system));
const sources = ref<string[]>(listOf(route.query.source));
const withTodos = ref(route.query.todos === "1");
const query = ref(typeof route.query.q === "string" ? route.query.q : "");
const q = refDebounced(query, 250);
type Grouping = "state" | "system" | "none";
const grouping = ref<Grouping>("state");

watch([states, statuses, severities, systems, sources, withTodos, q], () => {
  const next: Record<string, string> = {};
  if (states.value.length) next.state = states.value.join(",");
  if (statuses.value.length) next.status = statuses.value.join(",");
  if (severities.value.length) next.severity = severities.value.join(",");
  if (systems.value.length) next.system = systems.value.join(",");
  if (sources.value.length) next.source = sources.value.join(",");
  if (withTodos.value) next.todos = "1";
  if (q.value.trim()) next.q = q.value.trim();
  router.replace({ query: next });
});

const { data, error, pending, refresh } = canFail(await useFetch<{ items: Item[]; counts: Record<string, number>; view: string }>(() => `/api/engagements/${e.value.id}/findings`, {
  key: `engagement-findings-${e.value.id}`,
  query: computed(() => ({ q: q.value.trim() || undefined })),
  default: () => ({ items: [], counts: {}, view: "full" }),
}));

const all = computed(() => data.value.items.filter((f) => f.state !== "triage"));
const rows = computed(() =>
  all.value.filter(
    (f) =>
      (states.value.length ? states.value.includes(f.state ?? "") : f.state !== "dismissed") &&
      (!statuses.value.length || statuses.value.includes(f.status ?? "")) &&
      (!severities.value.length || severities.value.includes(f.severity)) &&
      (!systems.value.length || systems.value.includes(f.system?.id ?? "none")) &&
      (!sources.value.length || sources.value.includes(f.source ?? "")) &&
      (!withTodos.value || !!f.todos),
  ),
);
const filtered = computed(() => !!(states.value.length || statuses.value.length || severities.value.length || systems.value.length || sources.value.length || withTodos.value || q.value.trim()));
function clearFilters() {
  states.value = [];
  statuses.value = [];
  severities.value = [];
  systems.value = [];
  sources.value = [];
  withTodos.value = false;
  query.value = "";
}

const count = (pred: (f: Item) => boolean) => all.value.filter(pred).length;
const STATE_ORDER: FindingState[] = ["changes_requested", "draft", "in_review", "ready", "dismissed"];
const STATUS_ORDER: RemediationStatus[] = ["open", "in_progress", "ready_for_retest", "risk_accepted", "resolved", "false_positive"];
const severityOptions = computed(() => SEVERITIES.map((s) => ({ value: s, label: SEVERITY_META[s].label, count: count((f) => f.severity === s) })));
const stateOptions = computed(() => STATE_ORDER.map((s) => ({ value: s, label: FINDING_STATE_META[s].label, count: count((f) => f.state === s) })));
const statusOptions = computed(() => STATUS_ORDER.map((s) => ({ value: s, label: REMEDIATION_META[s].label, count: count((f) => f.status === s) })).filter((o) => o.count || statuses.value.includes(o.value)));
const systemOptions = computed(() => {
  const seen = new Map<string, string>();
  for (const f of all.value) seen.set(f.system?.id ?? "none", f.system ? `${f.system.key} ${f.system.name}` : "No system");
  return [...seen.entries()].map(([value, label]) => ({ value, label, count: count((f) => (f.system?.id ?? "none") === value) }));
});
const SOURCE_LABEL: Record<string, string> = { manual: "Written by hand", ai: "Drafted with AI", template: "From a template", agent: "From an agent", import: "Imported" };
const sourceOptions = computed(() => Object.keys(SOURCE_LABEL).map((s) => ({ value: s, label: SOURCE_LABEL[s]!, count: count((f) => f.source === s) })).filter((o) => o.count));
const todoCount = computed(() => count((f) => !!f.todos));
const released = computed(() => all.value.some((f) => f.status));

// ── Grouping ──
const groupKey = (f: Item): string => (grouping.value === "system" ? (f.system?.id ?? "none") : full.value ? (f.status ?? f.state ?? "") : (f.status ?? ""));
const groups = computed(() => {
  if (grouping.value === "none") return [{ key: "all", label: "", tone: null as null | string, items: rows.value }];
  const by = new Map<string, Item[]>();
  for (const f of rows.value) by.set(groupKey(f), [...(by.get(groupKey(f)) ?? []), f]);
  const order = grouping.value === "system" ? [...by.keys()].sort((a, b) => (a === "none" ? 1 : b === "none" ? -1 : groupLabel(a).localeCompare(groupLabel(b)))) : [...(full.value ? STATE_ORDER : []), ...STATUS_ORDER].filter((k) => by.has(k));
  return order.map((k) => ({ key: k, label: groupLabel(k), tone: grouping.value === "system" ? null : k, items: by.get(k)! }));
});
function groupLabel(k: string) {
  if (grouping.value === "system") {
    const f = all.value.find((x) => (x.system?.id ?? "none") === k);
    return f?.system ? `${f.system.key}  ${f.system.name}` : "No system";
  }
  return k in REMEDIATION_META ? (full.value ? `Released: ${REMEDIATION_META[k as RemediationStatus].label.toLowerCase()}` : remediationMeta(k).label) : stateMeta(k).label;
}
const groupingOptions = computed(() => [
  { value: "state" as const, label: full.value ? "By QA status" : "By remediation status" },
  { value: "system" as const, label: "By system" },
  { value: "none" as const, label: "Don't group" },
]);
const visible = computed(() => groups.value.flatMap((g) => g.items));

// ── Links ──
/** Said where the severity in the same row isn't what this score gives. */
function ratedApart(f: Item) {
  const shift = cvssShift(f.severity, f.cvssScore);
  return shift ? `${SEVERITY_META[shift.from].label} from CVSS. The testers rated it ${SEVERITY_META[f.severity as Severity].label}.` : "";
}
const href = (f: Item) => (full.value ? `/engagements/${e.value.id}/findings/${f.id}` : `/findings/${f.id}`);

// ── New finding ──
const newMode = ref<"blank" | "template" | null>(null);
const newMenuOpen = ref(false);
const draftOpen = ref(false);
const importOpen = ref(false);
const loaded = useAfterLoad();
const { me, can } = useMe();
const aiEnabled = computed(() => !!me.value?.ai?.enabled && can("ai.use"));
const aiBlocked = computed(() => e.value.aiExcluded || (!!e.value.label && !!me.value?.ai?.blockedLabels.includes(e.value.label)));
const newMenu = computed<MenuEntry[]>(() => [
  { label: "Blank finding", icon: "file-plus-2", description: "Start with a title and severity", onSelect: () => (newMode.value = "blank") },
  { label: "From a template", icon: "layout-template", description: "Start with text from the library", onSelect: () => (newMode.value = "template") },
  ...(aiEnabled.value
    ? [{ label: "Draft with AI", icon: "sparkles", description: aiBlocked.value ? "AI is turned off for this engagement" : "Add evidence and describe what you found", disabled: aiBlocked.value, onSelect: () => (draftOpen.value = true) }]
    : []),
  ...(me.value?.demo ? [] : [{ label: "Import from files", icon: "file-input", description: "Markdown, SysReptor or Ghostwriter", onSelect: () => (importOpen.value = true) }]),
]);
// "Import findings…" in the palette lands here with ?import=1.
onMounted(() => {
  if (route.query.import === undefined) return;
  importOpen.value = e.value.access.canWrite;
  void router.replace({ query: { ...route.query, import: undefined } });
});

// ── Keyboard ──
const active = ref(-1);
const search = ref<InstanceType<typeof TextField> | null>(null);
function focusRow(i: number) {
  if (!visible.value.length) return;
  active.value = Math.max(0, Math.min(visible.value.length - 1, i));
  nextTick(() => {
    const row = document.querySelector(`[data-row="${visible.value[active.value]?.id}"]`);
    row?.querySelector("a")?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  });
}
onKeyStroke(true, (ev) => {
  if (keyTaken(ev) || (ev.target as HTMLElement | null)?.closest?.("button,[role=dialog],[role=menu],[role=listbox]")) return;
  if (ev.key === "j" || ev.key === "ArrowDown") {
    ev.preventDefault();
    focusRow(active.value + 1);
  } else if (ev.key === "k" || ev.key === "ArrowUp") {
    ev.preventDefault();
    focusRow(active.value - 1);
  } else if (ev.key === "Enter" && !(ev.target as HTMLElement | null)?.closest("a") && visible.value[active.value]) {
    ev.preventDefault();
    navigateTo(href(visible.value[active.value]!));
  } else if (ev.key === "c" && e.value.access.canWrite) {
    ev.preventDefault();
    newMenuOpen.value = true;
  } else if (ev.key === "/") {
    ev.preventDefault();
    search.value?.focus();
  }
});
watch(rows, () => (active.value = Math.min(active.value, visible.value.length - 1)));
</script>

<template>
  <PageBody width="xl">
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <TextField ref="search" v-model="query" icon="search" placeholder="Search titles, descriptions and targets" class="w-full sm:w-72" aria-label="Search findings">
        <template #suffix><span class="hidden sm:inline-flex pointer-coarse:hidden"><Kbd shortcut="/" /></span></template>
      </TextField>
      <EngFilterChip v-model="severities" label="Severity" :options="severityOptions" />
      <EngFilterChip v-if="full" v-model="states" label="QA status" :options="stateOptions" />
      <EngFilterChip v-if="!full || released" v-model="statuses" label="Remediation status" :options="statusOptions" />
      <EngFilterChip v-if="systemOptions.length > 1" v-model="systems" label="System" :options="systemOptions" />
      <EngFilterChip v-if="full && sourceOptions.length > 1" v-model="sources" label="Source" :options="sourceOptions" />
      <Button v-if="full && (todoCount || withTodos)" size="xs" variant="secondary" icon="list-todo" class="min-h-7 max-sm:min-h-9" :pressed="withTodos" @click="withTodos = !withTodos">{{ $t("findings.todos.filter") }}</Button>
      <TextButton v-if="filtered" class="h-7 px-1.5" @click="clearFilters">Clear</TextButton>
      <div class="ml-auto flex min-w-0 flex-wrap items-center gap-2 max-md:w-full max-md:justify-between">
        <div class="hidden md:block"><Segmented v-model="grouping" aria-label="Group findings" :options="groupingOptions" size="xs" /></div>
        <Select v-model="grouping" :options="groupingOptions" class="min-w-0 max-w-40 flex-1 md:hidden" aria-label="Group findings" />
        <Menu v-if="e.access.canWrite" v-model:open="newMenuOpen" :items="newMenu" placement="bottom-end" width="w-72">
          <Button variant="primary" icon="plus" shortcut="C">New finding</Button>
        </Menu>
      </div>
    </div>

    <NuxtLink v-if="full && data.counts.triage" :to="`/engagements/${e.id}/triage`" class="mb-4 flex items-center gap-2.5 rounded-md border border-line bg-panel px-3 py-2 text-sm text-ink-2 hover:bg-hover">
      <Icon name="inbox" :size="15" class="text-accent" />
      <span class="flex-1">{{ plural(data.counts.triage, "finding") }} from agents and scans {{ data.counts.triage === 1 ? "is" : "are" }} waiting in triage.</span>
      <span class="text-xs font-medium text-accent">Review</span>
    </NuxtLink>

    <div v-if="rows.length" :class="['transition-opacity', pending && 'opacity-60']">
      <table aria-label="Findings" class="sk-table sk-directory">
        <thead class="max-sm:sr-only">
          <tr>
            <th class="hidden w-[6.5rem] sm:table-cell">Severity</th>
            <th class="hidden w-[3.75rem] sm:table-cell">ID</th>
            <th class="w-full">Finding</th>
            <th class="hidden w-[5.25rem] md:table-cell">System</th>
            <th v-if="full" class="hidden w-[4rem] text-right lg:table-cell">CVSS</th>
            <th v-if="grouping !== 'state'" class="hidden w-[9.375rem] sm:table-cell">{{ full ? "QA status" : "Status" }}</th>
            <th class="hidden w-[10rem] @[52rem]/page:table-cell">{{ full ? "Tester" : "Assignees" }}</th>
            <th v-if="!full || released" class="hidden w-[6.25rem] lg:table-cell">Due date</th>
            <th class="hidden w-[2.75rem] text-right xl:table-cell"><span class="sr-only">Evidence</span><Icon name="paperclip" :size="13" aria-hidden="true" /></th>
            <th class="hidden w-[6rem] text-right xl:table-cell">Updated</th>
          </tr>
        </thead>
        <tbody v-for="g in groups" :key="g.key">
          <tr v-if="g.label" class="pointer-events-none">
            <th scope="rowgroup" colspan="10" class="!h-9 bg-sunken/50">
              <span class="inline-flex items-center gap-2 text-xs font-medium text-ink-2">
                <template v-if="g.tone && g.tone in REMEDIATION_META"><RemediationBadge :status="g.tone" /></template>
                <FindingStateBadge v-else-if="g.tone" :state="g.tone" size="xs" />
                <span v-else :class="g.key !== 'none' && 'font-mono text-[0.75rem]'">{{ g.label }}</span>
                <span class="tabular-nums text-faint">{{ g.items.length }}</span>
              </span>
            </th>
          </tr>
          <tr
            v-for="f in g.items"
            :key="f.id"
            :data-row="f.id"
            data-href
            :data-active="visible[active]?.id === f.id"
            :class="f.state === 'dismissed' && 'sk-past'"
            @click="navigateTo(href(f))"
          >
            <td class="hidden sm:table-cell"><SeverityBadge :severity="f.severity" /></td>
            <td class="hidden sm:table-cell"><RefTag :value="f.ref" /></td>
            <td class="max-w-0 py-2 max-sm:py-3">
              <div class="flex items-start gap-2">
                <NuxtLink :to="href(f)" class="min-w-0 font-medium text-ink hover:underline max-sm:text-sm [overflow-wrap:anywhere]" @focus="active = visible.indexOf(f)" @click.stop>{{ f.title }}</NuxtLink>
                <TodoBadge v-if="f.todos" :count="f.todos" :to="`${href(f)}?todo=1`" class="mt-0.5" @click.stop />
              </div>
              <div class="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted sm:hidden">
                <SeverityBadge :severity="f.severity" />
                <RefTag :value="f.ref" muted />
                <span v-if="f.system">{{ f.system.key }}</span>
                <template v-if="grouping !== 'state'">
                  <RemediationBadge v-if="f.status" :status="f.status" />
                  <FindingStateBadge v-else :state="f.state" />
                </template>
              </div>
              <p v-if="full && (f.source === 'agent' || f.source === 'import')" class="flex items-center gap-1 truncate text-xs text-muted max-sm:mt-1">
                <Icon :name="f.source === 'agent' ? 'bot' : 'file-input'" :size="12" />{{ f.sourceDetail }}
              </p>
            </td>
            <td class="hidden whitespace-nowrap md:table-cell">
              <Tooltip v-if="f.system" :content="f.system.name"><span class="font-mono text-[0.75rem] text-ink-2">{{ f.system.key }}</span></Tooltip>
              <span v-else class="text-faint">—</span>
            </td>
            <td v-if="full" class="hidden text-right lg:table-cell">
              <Tooltip v-if="f.cvssScore != null" :content="ratedApart(f)">
                <span :class="['font-mono text-[0.75rem] font-semibold tabular-nums', SEV_TEXT[severityFromScore(f.cvssScore) ?? 'info']]">{{ f.cvssScore.toFixed(1) }}<span v-if="ratedApart(f)" class="sr-only">. {{ ratedApart(f) }}</span></span>
              </Tooltip>
              <span v-else class="text-faint">—</span>
            </td>
            <td v-if="grouping !== 'state'" class="hidden whitespace-nowrap sm:table-cell">
              <RemediationBadge v-if="f.status" :status="f.status" />
              <FindingStateBadge v-else :state="f.state" />
            </td>
            <td class="hidden max-w-[11.25rem] whitespace-nowrap @[52rem]/page:table-cell">
              <PersonName v-if="full" :person="f.assignee" :size="18" />
              <PersonNames v-else :people="f.fixers" />
            </td>
            <td v-if="!full || released" class="hidden lg:table-cell"><DueDate :due-at="f.dueAt" :status="f.status" compact /></td>
            <td class="hidden text-right text-xs tabular-nums xl:table-cell" :class="f.evidenceCount ? 'text-ink-2' : 'text-faint'">{{ f.evidenceCount || "—" }}</td>
            <td class="hidden whitespace-nowrap text-right text-xs tabular-nums text-muted xl:table-cell" :title="fullDate(f.updatedAt)">{{ timeAgo(f.updatedAt) }}</td>
          </tr>
        </tbody>
      </table>
      <p class="mt-3 hidden items-center gap-3 text-xs text-faint md:flex">
        <span class="inline-flex items-center gap-1"><Kbd shortcut="J" /><Kbd shortcut="K" /> move</span>
        <span class="inline-flex items-center gap-1"><Kbd shortcut="Enter" /> open</span>
        <span v-if="e.access.canWrite" class="inline-flex items-center gap-1"><Kbd shortcut="C" /> new finding</span>
      </p>
    </div>

    <LoadFailed v-else-if="error" title="Couldn't load the findings" :again="refresh" />
    <EmptyState
      v-else-if="filtered"
      icon="list-filter"
      title="No findings match" description="Change your search or clear the filters."
    >
      <Button variant="secondary" @click="clearFilters">Clear filters</Button>
    </EmptyState>
    <EmptyState
      v-else
      icon="bug"
      :title="full ? 'No findings yet' : 'No findings on your systems'"
      :description="full ? 'Create a finding, or import findings from a file. Scan results go to triage first.' : 'No findings from this engagement have been released for the systems you own.'"
    >
      <template v-if="e.access.canWrite">
        <Button variant="primary" icon="plus" @click="newMode = 'blank'">New finding</Button>
        <Button variant="secondary" icon="layout-template" @click="newMode = 'template'">From a template</Button>
        <Button v-if="aiEnabled && !aiBlocked" variant="secondary" icon="sparkles" @click="draftOpen = true">Draft with AI</Button>
        <Button v-if="!me?.demo" variant="secondary" icon="file-input" @click="importOpen = true">Import from files</Button>
      </template>
    </EmptyState>

    <EngNewFindingDialog v-model:mode="newMode" :engagement-id="e.id" :systems="e.systems" />
    <LazyEngImportFindingsDialog v-if="e.access.canWrite && (loaded || importOpen)" v-model:open="importOpen" :engagement-id="e.id" :systems="e.systems" :existing="data.items" @imported="() => { refresh(); refreshEngagement(); }" />
    <LazyEngDraftFindingDialog v-if="aiEnabled && !aiBlocked && e.access.canWrite && (loaded || draftOpen)" v-model:open="draftOpen" :engagement-id="e.id" :systems="e.systems" :lang="e.language" :notice="me?.ai?.notice ?? ''" />
  </PageBody>
</template>
