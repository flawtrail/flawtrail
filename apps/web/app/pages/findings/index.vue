<script setup lang="ts">
import { EmptyState, Icon, Segmented, Select, Spinner, TextField, Tooltip } from "@flawtrail/ui";
import { FINDING_STATES, REMEDIATION_STATUSES, SEVERITIES, SEVERITY_META, type Severity } from "@flawtrail/core";
import type { SelectOption } from "@flawtrail/ui";

// Findings across every engagement. System owners start with what is open on
// their systems; the team starts with everything, QA state included. Filters
// live in the URL, so a filtered list can be shared and bookmarked.

const route = useRoute();
const router = useRouter();
const { me, can, isOwner, isTester, atCustomer } = useMe();
const heading = isOwner.value && !atCustomer.value ? "My findings" : "Findings";
useHead({ title: heading });

type Scope = "all" | "owned" | "mine" | "accepted";
type Sort = "severity" | "due" | "updated" | "released";
const str = (v: unknown) => (typeof v === "string" ? v : "");

const scopeOptions = computed<{ label: string; value: Scope }[]>(() =>
  isOwner.value
    ? [
        { label: atCustomer.value ? "All findings" : "On my systems", value: "owned" },
        { label: "Assigned to me", value: "mine" },
        { label: "Risk accepted", value: "accepted" },
      ]
    : [
        { label: "All findings", value: "all" },
        { label: "Assigned to me", value: "mine" },
        { label: "Risk accepted", value: "accepted" },
      ],
);
const defaultScope: Scope = isOwner.value ? "owned" : "all";
// Owners care about what is still open; the team wants the whole picture.
const defaultStatus = isOwner.value ? "open" : "";
const ACTIVE_STATES = FINDING_STATES.filter((s) => s !== "dismissed").join(",");
const defaultState = isOwner.value ? "" : "active";

const f = reactive({
  scope: (str(route.query.scope) || defaultScope) as Scope,
  severity: str(route.query.severity).split(",").filter((s): s is Severity => (SEVERITIES as readonly string[]).includes(s)),
  status: route.query.status !== undefined ? str(route.query.status) : defaultStatus,
  state: route.query.state !== undefined ? str(route.query.state) : defaultState,
  customer: str(route.query.customer),
  system: str(route.query.system),
  engagement: str(route.query.engagement),
  overdue: route.query.overdue === "1",
  q: str(route.query.q),
  sort: (str(route.query.sort) || "severity") as Sort,
});
if (!scopeOptions.value.some((o) => o.value === f.scope)) f.scope = defaultScope;
// An accepted risk already has a status, even when the list opens from a saved link.
if (f.scope === "accepted") f.status = "";
watch(
  () => f.scope,
  (s) => {
    if (s === "accepted") f.status = "";
    else if (isOwner.value && !f.status) f.status = defaultStatus;
  },
);

// The search box updates the list after a short pause.
const search = ref(f.q);
let timer: ReturnType<typeof setTimeout> | undefined;
watch(search, (v) => {
  clearTimeout(timer);
  timer = setTimeout(() => (f.q = v.trim()), 250);
});

const { shown, more, reset, query: shownQuery } = useShown();
watch(f, reset, { deep: true });
const filterQuery = computed(() => ({
  scope: f.scope,
  severity: f.severity.join(",") || undefined,
  status: f.status === "any" ? undefined : f.status || undefined,
  state: f.state === "active" ? ACTIVE_STATES : f.state || undefined,
  customer: f.customer || undefined,
  system: f.system || undefined,
  engagement: f.engagement || undefined,
  overdue: f.overdue ? "1" : undefined,
  q: f.q || undefined,
  sort: f.sort,
}));
const { data, error, refresh, pending } = canFail(await useFetch("/api/findings", { query: computed(() => ({ ...filterQuery.value, take: shown.value })) }));

// Mirror the filters into the URL; defaults stay out of it.
watch(
  [f, shownQuery],
  () => {
    const q: Record<string, string> = { ...shownQuery.value };
    if (f.scope !== defaultScope) q.scope = f.scope;
    if (f.severity.length) q.severity = f.severity.join(",");
    if (f.status !== defaultStatus) q.status = f.status || "any";
    if (f.state !== defaultState) q.state = f.state;
    if (f.customer) q.customer = f.customer;
    if (f.system) q.system = f.system;
    if (f.engagement) q.engagement = f.engagement;
    if (f.overdue) q.overdue = "1";
    if (f.q) q.q = f.q;
    if (f.sort !== "severity") q.sort = f.sort;
    void router.replace({ query: q });
  },
  { deep: true },
);

const items = computed(() => data.value?.items ?? []);
function toggleSeverity(s: Severity) {
  f.severity = f.severity.includes(s) ? f.severity.filter((x) => x !== s) : [...f.severity, s];
}

const extraCount = computed(() => [
  f.scope !== "accepted" && f.status !== defaultStatus, f.state !== defaultState, !!f.customer, !!f.system, !!f.engagement, f.overdue,
].filter(Boolean).length);
const showFilters = ref(extraCount.value > 0);
// Fetched with the page only when the filters are open.
const { data: names, execute: loadNames } = await useFetch("/api/filters", { immediate: showFilters.value });
watch(showFilters, (open) => open && !names.value && void loadNames());
const { several: severalCustomers, ownName } = useCustomers();
const customerOptions = computed<SelectOption[]>(() => [{ label: "All customers", value: "" }, ...(me.value?.customers?.everyone ? [{ label: ownName.value, value: OWN_CUSTOMER }] : []), ...(names.value?.customers ?? []).map((c) => ({ label: c.name, value: c.id }))]);
const ofCustomer = (x: { customerId: string | null }) => !f.customer || x.customerId === customerId(f.customer);
const systemOptions = computed<SelectOption[]>(() => [{ label: "All systems", value: "" }, ...(names.value?.systems ?? []).filter(ofCustomer).map((s) => ({ label: `${s.key}  ${s.name}`, value: s.id }))]);
const engagementOptions = computed<SelectOption[]>(() => [{ label: "All engagements", value: "" }, ...(names.value?.engagements ?? []).filter(ofCustomer).map((e) => ({ label: `${e.code}  ${e.title}`, value: e.id }))]);
const statusOptions = computed<SelectOption[]>(() => [
  { label: "Unresolved", value: "open", description: "Open, in progress or ready for retest" },
  { label: "All statuses", value: isOwner.value ? "any" : "" },
  ...REMEDIATION_STATUSES.map((s) => ({ label: remediationMeta(s).label, value: s })),
]);
const stateOptions: SelectOption[] = [
  { label: "Not dismissed", value: "active" },
  { label: "All states", value: "" },
  ...FINDING_STATES.map((s) => ({ label: stateMeta(s).label, value: s })),
];
const sortOptions: SelectOption<Sort>[] = [
  { label: "Severity", value: "severity" },
  { label: "Due date", value: "due" },
  { label: "Recently updated", value: "updated" },
  { label: "Recently released", value: "released" },
];

const filtered = computed(() => f.severity.length > 0 || extraCount.value > 0 || !!f.q);
onBeforeUnmount(() => clearTimeout(timer));
function clear() {
  Object.assign(f, { severity: [], status: f.scope === "accepted" ? "" : defaultStatus, state: defaultState, customer: "", system: "", engagement: "", overdue: false, q: "" });
  search.value = "";
}

// The same list as CSV, all of it.
const exportUrl = computed(() => `/api/insights/export?${new URLSearchParams(Object.entries(filterQuery.value).filter((e): e is [string, string] => !!e[1] && e[0] !== "sort"))}`);

// j and k move through the list, Enter opens, / jumps to the search.
const active = ref(-1);
watch(items, () => (active.value = Math.min(active.value, items.value.length - 1)));
const searchField = ref<InstanceType<typeof TextField> | null>(null);
function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (keyTaken(e) || t?.closest?.("button,[role=dialog],[role=listbox],[role=menu],[role=radiogroup]")) return;
  if (e.key === "j" || e.key === "k") {
    e.preventDefault();
    const n = items.value.length;
    if (!n) return;
    if (e.key === "j" && active.value === n - 1 && !pending.value && data.value!.total > n) more();
    active.value = e.key === "j" ? Math.min(n - 1, active.value + 1) : Math.max(0, active.value - 1);
    nextTick(() => {
      const row = document.querySelector(`[data-row="${active.value}"]`);
      row?.querySelector("a")?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest" });
    });
  } else if (e.key === "Enter" && !t?.closest?.("a") && active.value >= 0 && items.value[active.value]) {
    e.preventDefault();
    void navigateTo(`/findings/${items.value[active.value]!.id}`);
  } else if (e.key === "c" && mayAdd.value) {
    e.preventDefault();
    creating.value = true;
  } else if (e.key === "/") {
    e.preventDefault();
    searchField.value?.focus();
  }
}
onMounted(() => window.addEventListener("keydown", onKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey));

// ── A new one, from anywhere ──
const mayAdd = computed(() => can("findings.write") || can("inbox.triage"));
const creating = ref(false);
// The palette's "New finding" lands here with ?new=1.
onMounted(() => {
  if (route.query.new === undefined) return;
  creating.value = mayAdd.value;
  void router.replace({ query: { ...route.query, new: undefined } });
});
useCommandSource(() => (mayAdd.value ? [{ id: "new-finding", label: "New finding", hint: "In an engagement or the inbox", icon: "plus", group: "Create", keywords: ["create", "report", "vulnerability", "inbox"], run: () => void (creating.value = true) }] : []));

const sevLetter = (s: Severity) => SEVERITY_META[s].label;
</script>

<template>
  <PageBody width="xl">
    <PageHeader :title="heading" :description="atCustomer ? 'All findings released to your organisation.' : isOwner ? 'Findings on your systems and findings assigned to you.' : 'All findings across the engagements you can access.'">
      <Tooltip v-if="can('insights.view')" content="Download this list as CSV. Findings in triage aren't included.">
        <Button :as="'a'" :href="exportUrl" size="sm" variant="secondary" icon="file-down" download>Export CSV</Button>
      </Tooltip>
      <Button v-if="mayAdd" size="sm" variant="primary" icon="plus" @click="creating = true">New finding</Button>
    </PageHeader>

    <div class="mb-4 flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <Segmented v-model="f.scope" :options="scopeOptions" class="scope" />
        <div class="flex min-w-0 grow items-center justify-end gap-2">
          <div class="min-w-0 flex-1 sm:max-w-64">
            <TextField ref="searchField" v-model="search" icon="search" placeholder="Search findings" aria-label="Search findings" />
          </div>
          <button
            type="button" :aria-expanded="showFilters" aria-controls="extra-filters"
            class="flex h-9 items-center gap-2 rounded-md border border-line bg-panel px-3 text-sm font-medium hover:border-line-strong"
            :class="(extraCount > 0 || f.severity.length > 0 || showFilters) && 'border-accent/40 text-accent'"
            @click="showFilters = !showFilters"
          >
            <Icon name="sliders-horizontal" :size="15" /> Filters {{ extraCount + f.severity.length || "" }}
          </button>
        </div>
      </div>
      <div
        v-show="showFilters"
        id="extra-filters"
        class="sk-card grid grid-cols-2 items-end gap-3 p-4 max-[360px]:grid-cols-1"
        :class="isOwner ? '@[40rem]/page:grid-cols-[1fr_1fr_1.4fr_auto]' : severalCustomers ? '@[45rem]/page:grid-cols-3 @[62rem]/page:grid-cols-[1fr_1.1fr_1.1fr_1fr_1.3fr_auto]' : '@[45rem]/page:grid-cols-[1fr_1.15fr_1fr_1.4fr_auto]'"
      >
        <Select v-model="f.status" :options="statusOptions" label="Status" :disabled="f.scope === 'accepted'" />
        <Select v-if="!isOwner" v-model="f.state" :options="stateOptions" label="QA status" />
        <Select v-if="severalCustomers" v-model="f.customer" :options="customerOptions" label="Customer" @update:model-value="(f.system = ''), (f.engagement = '')" />
        <Select v-model="f.system" :options="systemOptions" label="System" />
        <Select v-model="f.engagement" :options="engagementOptions" label="Engagement" />
        <Button size="md" variant="secondary" :pressed="f.overdue" icon="alarm-clock" :class="f.overdue && 'text-danger'" @click="f.overdue = !f.overdue">Overdue</Button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="flex flex-wrap items-center gap-1.5" :class="!showFilters && !f.severity.length && 'max-sm:hidden'" role="group" aria-label="Severity">
          <button
            v-for="s in SEVERITIES"
            :key="s"
            type="button"
            :aria-pressed="f.severity.includes(s)"
            :class="[
              'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium ring-1 ring-inset transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
              f.severity.includes(s) ? [SEV_SOFT[s], 'ring-current'] : 'bg-panel text-ink-2 ring-line hover:ring-line-strong',
            ]"
            @click="toggleSeverity(s)"
          >
            <Icon v-if="f.severity.includes(s)" name="check" :size="13" />
            <span v-else :class="['size-2 rounded-full', SEV_BG[s]]" aria-hidden="true" />
            {{ sevLetter(s) }}
            <span class="tabular-nums">{{ data?.bySeverity[s] ?? (error ? "–" : 0) }}</span>
          </button>
        </div>
        <Button v-if="filtered" size="sm" variant="ghost" icon="x" @click="clear">Clear</Button>
        <span v-if="!error" class="text-xs text-muted sm:hidden" aria-live="polite">{{ plural(data?.total ?? 0, "finding") }}</span>
        <div class="ml-auto flex items-center gap-2 text-xs text-muted">
          <span class="hidden sm:inline">Sort by</span>
          <div class="w-40"><Select v-model="f.sort" :options="sortOptions" aria-label="Sort by" /></div>
        </div>
      </div>
    </div>

    <p class="mb-2 flex items-center gap-2 text-xs text-muted" aria-live="polite">
      <span v-if="!error" class="hidden tabular-nums sm:inline">{{ plural(data?.total ?? 0, "finding") }}</span>
      <Spinner v-if="pending" :size="13" />
      <span class="ml-auto hidden items-center gap-1 lg:flex"><kbd class="sk-kbd">j</kbd><kbd class="sk-kbd">k</kbd> to move, <kbd class="sk-kbd">Enter</kbd> to open</span>
    </p>

    <HomeFindingList v-if="items.length" :items="items" :meta="isOwner ? 'due' : 'status'" class="sk-card lg:hidden" />
    <div v-if="items.length" class="hidden lg:block">
      <table class="sk-table sk-directory table-fixed">
        <thead>
          <tr>
            <th class="w-[7.5rem]">Severity</th>
            <th>Finding</th>
            <th class="w-[4.5rem]">System</th>
            <th class="w-40">Status</th>
            <th class="w-40">Due date</th>
            <th class="hidden w-36 xl:table-cell">Assignees</th>
            <th class="hidden w-28 2xl:table-cell">Ticket</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(i, n) in items"
            :key="i.id"
            :data-row="n"
            :data-href="`/findings/${i.id}`"
            :data-active="n === active"
            @click="navigateTo(`/findings/${i.id}`)"
          >
            <td><SeverityBadge :severity="i.severity" /></td>
            <td class="py-2.5">
              <NuxtLink :to="`/findings/${i.id}`" class="block text-base [overflow-wrap:anywhere] font-medium tracking-tight text-ink focus-visible:underline" :title="i.title" @click.stop @focus="active = n">{{ i.title }}</NuxtLink>
              <span class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted [overflow-wrap:anywhere]">
                <RefTag v-if="i.fullRef || i.ref" :value="i.fullRef ?? i.ref" muted />
                <span v-if="i.fixers.length" class="xl:hidden">{{ i.fixers.map((p) => p.name).join(", ") }}</span>
                <span v-if="i.ticket" class="2xl:hidden">{{ i.ticket }}</span>
              </span>
            </td>
            <td>
              <span v-if="i.system" class="font-mono text-[0.75rem] text-ink-2 [overflow-wrap:anywhere]" :title="i.system.name">{{ i.system.key }}</span>
              <span v-else class="text-faint">—</span>
            </td>
            <td>
              <RemediationBadge v-if="i.status" :status="i.status" />
              <FindingStateBadge v-else :state="i.state" size="xs" />
            </td>
            <td>
              <span v-if="i.status === 'risk_accepted' && i.riskUntil" class="text-xs whitespace-nowrap text-muted" :title="`Risk accepted until ${fullDate(i.riskUntil)}`">Until {{ formatDate(i.riskUntil) }}</span>
              <DueDate v-else :due-at="i.dueAt" :status="i.status" />
            </td>
            <td class="hidden xl:table-cell"><PersonNames :people="i.fixers" class="text-sm" /></td>
            <td class="hidden [overflow-wrap:anywhere] 2xl:table-cell"><span v-if="i.ticket" class="font-mono text-[0.75rem] text-ink-2">{{ i.ticket }}</span><span v-else class="text-faint">—</span></td>
          </tr>
        </tbody>
      </table>
    </div>
    <ListMore v-if="items.length" :here="items.length" :total="data!.total" :pending="pending" @more="more" />
    <LoadFailed v-else-if="error" title="Couldn't load the findings" :again="refresh" />
    <EmptyState
      v-else-if="!pending"
      icon="bug"
      :title="filtered ? 'No findings match these filters' : isOwner ? 'No open findings' : 'No findings yet'"
      :description="filtered ? 'Change or clear the filters.' : isOwner ? 'When a report for one of your systems is delivered, its findings appear here with a due date.' : isTester ? 'Findings from testers and agents appear here.' : 'When a report is delivered, the findings that you can see appear here.'"
    >
      <Button v-if="filtered" size="sm" variant="secondary" @click="clear">Clear filters</Button>
    </EmptyState>

    <FindingNewDialog v-model:open="creating" />
  </PageBody>
</template>

<style scoped>
@media (max-width: 639px) {
  .scope { width: 100%; }
  .scope :deep([data-part="item"]) {
    min-width: 0;
    height: 38px;
    padding: 0 4px;
    font-size: 12px;
    line-height: 1.25;
    white-space: normal;
    text-align: center;
  }
}
</style>
