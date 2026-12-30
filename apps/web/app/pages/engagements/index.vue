<script setup lang="ts">
import { ENGAGEMENT_LIST_ORDER, ENGAGEMENT_TYPES, ENGAGEMENT_TYPE_META, type SeverityCounts } from "@flawtrail/core";
import { Button, EmptyState, Icon, Segmented, Select, TextField } from "@flawtrail/ui";
import { refDebounced } from "@vueuse/core";

// Every engagement the reader can open, grouped by where it is in its life.
// The team sees its work in progress; system owners see what was delivered
// to them.

interface Row {
  id: string;
  code: string;
  title: string;
  type: string;
  status: string;
  summary: string;
  startDate: string | null;
  endDate: string | null;
  deliveredAt: string | null;
  updatedAt: string;
  locked: boolean;
  vendor: { id: string; name: string } | null;
  customer: { id: string; key: string; name: string } | null;
  lead: { id: string; name: string; kind: string } | null;
  myRole: string | null;
  team: { id: string; name: string; kind: string; role: string }[];
  systems: { id: string; key: string; name: string }[];
  findings: { severity: SeverityCounts; total: number; triage: number; inReview: number; draft: number; ready: number; open: number; overdue: number };
  view: "full" | "released";
}

useHead({ title: "Engagements" });
const route = useRoute();
const router = useRouter();
const { me, can, isTester, atCustomer } = useMe();
const { counts: waiting } = useWaiting();
const { several: severalCustomers, choices: customerChoices } = useCustomers();
const { load } = useWorkspace();
if (severalCustomers.value) onMounted(() => void load().catch(() => null));

type StatusFilter = "open" | "delivered" | "all" | "asked";
const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;
// Links may name a single engagement status (Insights does): map it to the filter that shows it.
const STATUS_FILTER: Record<string, StatusFilter> = { open: "open", planned: "open", active: "open", reporting: "open", delivered: "delivered", closed: "delivered", all: "all", cancelled: "all", asked: "asked" };
// Tests people ask for: whoever plans them sees all, and whoever asked their own.
const decides = !!me.value?.asking?.decides;
const asks = decides || !!me.value?.asking?.may;
const standard = isTester.value ? "open" : "all";
const linkedStatus = () => STATUS_FILTER[one(route.query.status) ?? ""] ?? standard;
const status = ref<StatusFilter>(linkedStatus());
const type = ref<string>(one(route.query.type) ?? "all");
const customer = ref<string>(one(route.query.customer) ?? "all");
const customerOptions = computed(() => [{ value: "all", label: "All customers" }, ...customerChoices.value]);
const mine = ref(one(route.query.mine) === "1");
const query = ref(one(route.query.q) ?? "");
const q = refDebounced(query, 250);

const { shown, more, reset, query: shownQuery } = useShown();
watch([status, type, customer, mine, q], reset);
watch([status, type, customer, mine, q, shownQuery], () => {
  const next: Record<string, string> = { ...shownQuery.value };
  if (status.value !== standard) next.status = status.value;
  if (status.value === "asked") return void router.replace({ query: { ...next, ...(route.query.ask ? { ask: route.query.ask } : {}) } });
  if (type.value !== "all") next.type = type.value;
  if (customer.value !== "all") next.customer = customer.value;
  if (mine.value) next.mine = "1";
  if (q.value.trim()) next.q = q.value.trim();
  router.replace({ query: next });
});

// While the tests people ask for are there, the list behind them stays as it was.
const listed = ref(status.value === "asked" ? standard : status.value);
watch(status, (s) => s !== "asked" && (listed.value = s));
const params = computed(() => ({
  status: listed.value === "open" ? "open" : listed.value === "delivered" ? "delivered,closed" : undefined,
  type: type.value === "all" ? undefined : type.value,
  customer: customer.value === "all" ? undefined : customer.value,
  mine: mine.value ? "1" : undefined,
  q: q.value.trim() || undefined,
  by: "status",
  take: shown.value,
}));
const { data, error, refresh, pending } = canFail(await useFetch<{ items: Row[]; total: number; byStatus: Record<string, number>; canCreate: boolean }>("/api/engagements", { key: "engagements-list", query: params, default: () => ({ items: [], total: 0, byStatus: {}, canCreate: false }) }));

const groups = computed(() =>
  ENGAGEMENT_LIST_ORDER.map((s) => ({ status: s, meta: engagementStatusMeta(s), items: data.value.items.filter((e) => e.status === s) })).filter((g) => g.items.length),
);
const filtered = computed(() => type.value !== "all" || customer.value !== "all" || mine.value || !!q.value.trim());

const statusOptions = computed(() => [
  ...(isTester.value ? [{ value: "open" as const, label: "In progress" }, { value: "delivered" as const, label: "Delivered" }] : []),
  { value: "all" as const, label: "All" },
  ...(decides ? [{ value: "asked" as const, label: "Test requests", count: waiting.value.asks }] : asks || status.value === "asked" ? [{ value: "asked" as const, label: "Test requests", count: waiting.value.askedBack }] : []),
]);
// A link from the home page or an email, while this page is open already.
watch(() => route.query.status, () => route.path === "/engagements" && linkedStatus() !== status.value && (status.value = linkedStatus()));
const typeOptions = [{ value: "all", label: "All types" }, ...ENGAGEMENT_TYPES.map((t) => ({ value: t, label: ENGAGEMENT_TYPE_META[t].label, icon: ENGAGEMENT_TYPE_META[t].icon }))];

const creating = ref(false);
const start = ref<{ title?: string; type?: string }>({});
// The palette's "New engagement" lands here with ?new=1. A plugin can say what to
// fill in: ?new=1&title=Kelpie+Pay&kind=bug_bounty.
onMounted(() => {
  const { new: asked, title, kind, ...rest } = route.query;
  if (asked === undefined) return;
  start.value = { title: one(title)?.slice(0, 200), type: one(kind) };
  creating.value = data.value.canCreate;
  void router.replace({ query: rest });
});

function window_(e: Row) {
  const s = e.startDate, en = e.endDate;
  if (!s && !en) return "Not scheduled";
  const short = (d: string) => formatDate(d, { day: "numeric", month: "short" });
  if (s && en) return `${short(s)} – ${short(en)}`;
  return s ? `From ${short(s)}` : `Until ${short(en!)}`;
}
function windowHint(e: Row): { text: string; tone: string } | null {
  if (e.status === "delivered" || e.status === "closed") return e.deliveredAt ? { text: `Delivered ${formatDate(e.deliveredAt, { day: "numeric", month: "short" })}`, tone: "text-muted" } : null;
  if (e.status === "planned" && e.startDate) {
    const d = daysFrom(e.startDate);
    return d > 0 ? { text: `Starts in ${plural(d, "day")}`, tone: "text-muted" } : d === 0 ? { text: "Starts today", tone: "text-accent" } : { text: `Planned to start ${plural(-d, "day")} ago`, tone: "text-warning" };
  }
  if (e.status === "active" && e.endDate) {
    const d = daysFrom(e.endDate);
    return d > 0 ? { text: `${plural(d, "day")} left`, tone: d <= 2 ? "text-warning" : "text-muted" } : d === 0 ? { text: "Ends today", tone: "text-warning" } : { text: `Ran ${plural(-d, "day")} over`, tone: "text-warning" };
  }
  return null;
}
const go = (e: Row) => navigateTo(`/engagements/${e.id}`);
</script>

<template>
  <PageBody width="xl">
    <PageHeader title="Engagements" :description="isTester ? 'All tests, from planning to the delivered report.' : can('systems.view_all') && !atCustomer ? 'All delivered tests.' : 'Delivered tests of your systems.'">
      <Button v-if="asks && !data.canCreate" variant="primary" icon="plus" @click="navigateTo('/ask')">Request a test</Button>
      <Button v-if="data.canCreate" variant="primary" icon="plus" @click="creating = true">New engagement</Button>
    </PageHeader>

    <div class="mb-4 flex flex-wrap items-center gap-2">
      <Segmented v-if="statusOptions.length > 1" v-model="status" aria-label="Engagements to show" :options="statusOptions" />
      <template v-if="status !== 'asked'">
        <div class="contents max-sm:flex max-sm:w-full max-sm:gap-2">
          <Select v-model="type" :options="typeOptions" class="max-sm:min-w-0 max-sm:flex-1 sm:w-40" aria-label="Type of test" />
          <Select v-if="severalCustomers" v-model="customer" :options="customerOptions" class="max-sm:min-w-0 max-sm:flex-1 sm:w-48" aria-label="Customer" />
        </div>
        <Button v-if="isTester" variant="secondary" size="sm" :pressed="mine" :icon="mine ? 'check' : 'user-round'" :class="mine && 'border-accent text-accent'" @click="mine = !mine">My engagements</Button>
        <TextField v-model="query" icon="search" placeholder="Title or code" class="ml-auto max-sm:min-w-0 max-sm:flex-1 sm:w-52" aria-label="Search engagements" />
      </template>
    </div>

    <AskList v-if="status === 'asked'" :side="decides ? 'team' : 'asker'" />
    <div v-else-if="groups.length" :class="['transition-opacity', pending && 'opacity-60']">
      <table aria-label="Engagements" class="sk-table sk-directory">
        <thead>
          <tr>
            <th class="w-full">Engagement</th>
            <th class="hidden w-[10.5rem] md:table-cell">Testing window</th>
            <th class="hidden w-[8rem] xl:table-cell">Team</th>
            <th class="hidden w-[15.625rem] sm:table-cell">Findings</th>
            <th class="hidden w-[6rem] text-right xl:table-cell">Updated</th>
          </tr>
        </thead>
        <tbody v-for="g in groups" :key="g.status">
          <tr class="pointer-events-none">
            <th scope="rowgroup" colspan="5" class="!h-10 bg-bg">
              <span class="inline-flex items-center gap-2 text-xs font-medium text-ink-2">
                <EngagementStatusBadge :status="g.status" size="xs" />
                <span class="tabular-nums text-faint">{{ data.byStatus[g.status] }}</span>
              </span>
            </th>
          </tr>
          <tr v-for="e in g.items" :key="e.id" data-href @click="go(e)">
            <td class="max-w-0 py-4">
              <NuxtLink :to="`/engagements/${e.id}`" class="block text-base font-semibold tracking-tight text-ink [overflow-wrap:anywhere] hover:underline" @click.stop>{{ e.title }}</NuxtLink>
              <p class="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                <RefTag :value="e.code" muted />
                <LockedMark v-if="e.locked" />
                <span v-if="e.customer" class="truncate font-medium text-ink-2">{{ e.customer.name }}</span>
                <span class="inline-flex shrink-0 items-center gap-1"><Icon :name="engagementTypeMeta(e.type).icon" :size="12" />{{ engagementTypeMeta(e.type).label }}</span>
                <span v-if="e.systems.length" class="truncate font-mono text-[0.6875rem] text-ink-2" :title="e.systems.map((s) => s.name).join(', ')">{{ e.systems.map((s) => s.key).join(" ") }}</span>
                <span v-if="e.vendor" class="hidden min-w-0 truncate md:inline">{{ e.vendor.name }}</span>
                <span class="md:hidden">{{ window_(e) }}</span>
              </p>
              <SeverityBar v-if="e.findings.total" class="mt-3 sm:hidden" :counts="e.findings.severity" />
            </td>
            <td class="hidden whitespace-nowrap md:table-cell">
              <p class="tabular-nums text-ink-2">{{ window_(e) }}</p>
              <p v-if="windowHint(e)" :class="['text-xs', windowHint(e)!.tone]">{{ windowHint(e)!.text }}</p>
            </td>
            <td class="hidden xl:table-cell">
              <div class="flex items-center gap-2">
                <EngTeamStack :people="e.team" :max="4" />
                <span v-if="e.lead" class="hidden truncate text-xs text-muted 2xl:inline">{{ e.lead.name }}</span>
              </div>
            </td>
            <td class="hidden whitespace-nowrap sm:table-cell">
              <SeverityBar v-if="e.findings.total" :counts="e.findings.severity" />
              <span v-else class="text-xs text-faint">{{ e.status === "planned" ? "Not started" : "No findings yet" }}</span>
              <p v-if="e.view === 'full' && (e.findings.triage || e.findings.inReview)" class="mt-1.5 flex gap-3 text-xs">
                <span v-if="e.findings.triage" class="font-medium text-accent">{{ e.findings.triage }} in triage</span>
                <span v-if="e.findings.inReview" class="text-info">{{ e.findings.inReview }} in review</span>
              </p>
              <p v-else-if="e.findings.open" class="mt-0.5 flex gap-3 text-xs">
                <span class="text-ink-2">{{ e.findings.open }} open</span>
                <span v-if="e.findings.overdue" class="inline-flex items-center gap-1 font-semibold text-danger"><Icon name="alarm-clock" :size="12" />{{ e.findings.overdue }} overdue</span>
              </p>
            </td>
            <td class="hidden whitespace-nowrap text-right text-xs tabular-nums text-muted xl:table-cell" :title="fullDate(e.updatedAt)">{{ timeAgo(e.updatedAt) }}</td>
          </tr>
        </tbody>
      </table>
      <ListMore :here="data.items.length" :total="data.total" :pending="pending" @more="more" />
    </div>

    <LoadFailed v-else-if="error" title="Couldn't load the engagements" :again="refresh" />
    <EmptyState
      v-else
      icon="crosshair"
      :title="filtered ? 'No engagements match' : status === 'delivered' ? 'No delivered engagements yet' : isTester ? 'No engagements in progress' : 'No delivered reports yet'"
      :description="filtered ? 'Change your search or clear the filters.' : isTester ? 'Create an engagement to set the scope, team, dates and checklists.' : can('systems.view_all') && !atCustomer ? 'When a report is delivered, you find it here with its findings.' : 'When a report on one of your systems is delivered, you find it here with its findings.'"
    >
      <Button v-if="filtered" variant="secondary" @click="type = 'all'; customer = 'all'; mine = false; query = ''">Clear filters</Button>
      <Button v-else-if="data.canCreate" variant="primary" icon="plus" @click="creating = true">New engagement</Button>
    </EmptyState>

    <EngNewEngagementDialog v-model:open="creating" v-bind="start" />
  </PageBody>
</template>
