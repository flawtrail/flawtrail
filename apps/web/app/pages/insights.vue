<script setup lang="ts">
import { Button, Icon, LoadingText, Menu, Segmented, Select, Spinner, type MenuEntry } from "@flawtrail/ui";
import { SEVERITIES, SEVERITY_META } from "@flawtrail/core";

// Remediation statistics for security management. The figures at the top are
// the state right now; everything under the period control covers that
// period. All of it is limited to the findings the reader may see.

useHead({ title: "Insights" });
definePageMeta({ middleware: [() => (useMe().can("insights.view") ? undefined : navigateTo("/"))] });

type Range = "30d" | "90d" | "12m" | "all";
const range = useCookie<Range>("sk-insights-range", { default: () => "12m" });
if (!["30d", "90d", "12m", "all"].includes(range.value)) range.value = "12m";
const { several: severalCustomers, choices: customerChoices } = useCustomers();
const customer = ref("all");
const customerOptions = computed(() => [{ value: "all", label: "All customers" }, ...customerChoices.value]);
const only = computed(() => (customer.value === "all" ? undefined : customer.value));
/** The same choice in a link from here. */
const also = computed(() => (only.value ? `&customer=${only.value}` : ""));
const { data, pending, error, refresh } = canFail(await useFetch("/api/insights", { query: computed(() => ({ range: range.value, customer: only.value })) }));
const { data: workspace, load } = useWorkspace();
onMounted(() => void load().catch(() => null));

const RANGE_LABEL: Record<Range, string> = { "30d": "the last 30 days", "90d": "the last 90 days", "12m": "the last 12 months", all: "all time" };

const chart = computed(() => foundColumns(data.value?.found ?? [], data.value?.unit ?? "month"));

const fmt = (n: number) => n.toLocaleString("en-GB");
const days = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-GB", { maximumFractionDigits: n < 10 ? 1 : 0 }));
const deadlineRows = computed(() => {
  const d = data.value;
  if (!d) return [];
  return [
    { severity: null, sla: d.sla.overall, fixes: d.mttr.overall },
    ...SEVERITIES.map((severity) => ({ severity, sla: d.sla.bySeverity[severity], fixes: d.mttr.bySeverity[severity] })),
  ];
});
const openMax = computed(() => Math.max(1, ...SEVERITIES.map((s) => data.value?.open[s] ?? 0)));

const systems = computed(() =>
  (data.value?.topSystems ?? []).map((t) => ({
    name: t.system?.name ?? "No system",
    code: t.system?.key || undefined,
    count: t.risk,
    to: t.system ? `/systems/${t.system.id}` : `/findings?status=open${also.value}`,
    detail: `Risk score ${t.risk}: ${plural(t.open, "open finding")} (${severityParts(t.counts)})`,
  })),
);
const engagementItems = computed(() =>
  Object.entries(data.value?.engagements ?? {})
    .filter(([s, n]) => n > 0 || ["planned", "active", "reporting"].includes(s))
    .map(([s, n]) => ({ name: engagementStatusMeta(s).label, count: n, to: `/engagements?status=${s}${also.value}` })),
);
const SOURCE_LABEL: Record<string, string> = { manual: "Written by a tester", ai: "Drafted with AI", template: "From a template", agent: "Submitted by an agent", import: "Scanner import" };
const sourceItems = computed(() => Object.entries(data.value?.sources ?? {}).map(([s, n]) => ({ name: SOURCE_LABEL[s] ?? s, count: n })));
const retestItems = computed(() => {
  const r = data.value?.retests;
  return r
    ? [
        { name: "Fix verified", count: r.passed },
        { name: "Still vulnerable", count: r.failed },
        { name: "Cancelled", count: r.cancelled },
      ]
    : [];
});
const retestRate = computed(() => {
  const r = data.value?.retests;
  return r && r.passed + r.failed ? Math.round((r.passed / (r.passed + r.failed)) * 100) : null;
});

const exportItems = computed<MenuEntry[]>(() => [
  { label: "All findings", icon: "file-down", description: "All findings you can access, one per row", onSelect: () => downloadFile(`/api/insights/export?${also.value.slice(1)}`) },
  { label: "Released findings", icon: "file-down", description: "Only findings released to system owners", onSelect: () => downloadFile(`/api/insights/export?released=1${also.value}`) },
  { label: "Overdue findings", icon: "alarm-clock", description: "Open findings past their due date", onSelect: () => downloadFile(`/api/insights/export?overdue=1${also.value}`) },
]);
</script>

<template>
  <PageBody width="xl">
    <PageHeader title="Insights" description="Open risk, due dates and remediation times across the systems you can access.">
      <Select v-if="severalCustomers" v-model="customer" :options="customerOptions" class="w-52" aria-label="Customer" />
      <Menu :items="exportItems" placement="bottom-end" width="w-80">
        <Button variant="secondary" icon="download" icon-right="chevron-down">Export CSV</Button>
      </Menu>
    </PageHeader>

    <LoadFailed v-if="error" title="Couldn't load the statistics" :again="refresh" />

    <template v-if="data">
      <!-- Right now: not affected by the period below. -->
      <section class="mb-6" aria-labelledby="h-now">
        <h2 id="h-now" class="sr-only">Right now</h2>
        <ul class="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:gap-5">
          <li><NuxtLink :to="`/findings?status=open${also}`" class="sk-card relative flex h-full flex-col gap-2 p-4 hover:border-accent sm:p-5">
            <span class="order-2 text-sm font-medium text-muted">Open findings <Icon name="shield-alert" :size="33" class="absolute right-4 top-4 rounded-md bg-accent-soft p-2 text-accent" /></span>
            <span class="order-1 font-display text-[2rem] font-extrabold leading-none tracking-[-0.02em] text-ink">{{ fmt(data.open.total) }}</span>
          </NuxtLink></li>
          <li><NuxtLink :to="`/findings?overdue=1${also}`" class="sk-card relative flex h-full flex-col gap-2 p-4 hover:border-accent sm:p-5">
            <span class="order-2 text-sm font-medium text-muted">Overdue <Icon name="alarm-clock" :size="33" class="absolute right-4 top-4 rounded-md bg-danger-soft p-2 text-danger" /></span>
            <span :class="['order-1 font-display text-[2rem] font-extrabold leading-none tracking-[-0.02em]', data.overdue.total ? 'text-danger' : 'text-ink']">{{ fmt(data.overdue.total) }}</span>
          </NuxtLink></li>
          <li><NuxtLink :to="`/findings?scope=accepted${also}`" class="sk-card relative flex h-full flex-col gap-2 p-4 hover:border-accent sm:p-5">
            <span class="order-2 text-sm font-medium text-muted">Risk accepted <Icon name="shield-check" :size="33" class="absolute right-4 top-4 rounded-md bg-success-soft p-2 text-success" /></span>
            <span class="order-1 font-display text-[2rem] font-extrabold leading-none tracking-[-0.02em] text-ink">{{ fmt(data.riskAcceptances.active) }}</span>
          </NuxtLink></li>
          <li><NuxtLink to="/retests" class="sk-card relative flex h-full flex-col gap-2 p-4 hover:border-accent sm:p-5">
            <span class="order-2 text-sm font-medium text-muted">Awaiting retest <Icon name="repeat" :size="33" class="absolute right-4 top-4 rounded-md bg-info-soft p-2 text-info" /></span>
            <span class="order-1 font-display text-[2rem] font-extrabold leading-none tracking-[-0.02em] text-ink">{{ fmt(data.retests.pending) }}</span>
          </NuxtLink></li>
        </ul>

        <div class="mt-5 grid gap-5 lg:grid-cols-2">
          <div class="sk-card flex flex-col p-4 sm:p-5">
            <h3 id="h-severity" class="sk-card-title mb-1">Open by severity</h3>
            <p class="mb-3 text-xs text-muted">Released findings that are open, in progress or ready for retest.</p>
            <table aria-labelledby="h-severity" class="sk-table h-full max-sm:[&_td]:px-1 max-sm:[&_th]:px-1">
              <thead>
                <tr>
                  <th class="w-32">Severity</th>
                  <th>Open</th>
                  <th class="w-24 text-right">Overdue</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="s in SEVERITIES" :key="s" :data-href="`/findings?severity=${s}&status=open`" @click="navigateTo(`/findings?severity=${s}&status=open`)">
                  <td>
                    <NuxtLink :to="`/findings?severity=${s}&status=open`" class="inline-flex min-h-6 items-center gap-2 text-ink-2" @click.stop><span class="size-2.5 rounded-[2px]" :style="{ background: SEV_CHART[s] }" aria-hidden="true" />{{ SEVERITY_META[s].label }}</NuxtLink>
                  </td>
                  <td>
                    <span class="flex items-center gap-2">
                      <span v-if="data.open[s]" class="h-2.5 rounded-full" :style="{ background: SEV_CHART[s], width: `calc(${(data.open[s] / openMax) * 100}% - 2.5rem)`, minWidth: '3px' }" />
                      <span :class="['text-xs tabular-nums', data.open[s] ? 'text-ink' : 'text-faint']">{{ data.open[s] }}</span>
                    </span>
                  </td>
                  <td :class="['text-right tabular-nums', data.overdue[s] ? 'font-semibold text-danger' : 'text-faint']">{{ data.overdue[s] }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="grid gap-5">
            <div class="sk-card p-4 sm:p-5">
              <h3 class="sk-card-title mb-1">Systems with the most open risk</h3>
              <p class="mb-3 text-xs text-muted">Risk score: points per open finding. Critical 10, high 5, medium 2, low 1.</p>
              <BarList :items="systems" unit="point" name-width="14rem" empty="No open findings on any system." />
            </div>
            <div class="sk-card p-4 sm:p-5">
              <h3 class="sk-card-title mb-3">Engagements by status</h3>
              <BarList :items="engagementItems" unit="engagement" empty="No engagements yet." />
            </div>
          </div>
          <div class="sk-card p-4 lg:col-span-2 sm:p-5">
            <h3 class="sk-card-title mb-1">Risk acceptances expiring within 30 days</h3>
            <p class="mb-3 text-xs text-muted">The finding reopens when the acceptance expires, unless the owner renews it.</p>
            <ul v-if="data.riskAcceptances.expiringSoon.length" class="border-t border-line">
              <li v-for="f in data.riskAcceptances.expiringSoon" :key="f.id" class="border-b border-line">
                <NuxtLink :to="`/findings/${f.id}`" class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2 hover:bg-hover sm:-mx-2">
                  <SeverityBadge :severity="f.severity" variant="square" />
                  <span class="flex min-w-0 items-baseline gap-2.5">
                    <RefTag :value="f.ref" muted class="hidden sm:inline" />
                    <span class="text-sm text-ink [overflow-wrap:anywhere]">{{ f.title }}</span>
                  </span>
                  <span class="flex items-center gap-3 text-xs whitespace-nowrap text-muted">
                    <span v-if="f.system" class="font-mono text-[0.75rem]">{{ f.system.key }}</span>
                    Expires {{ formatDate(f.riskUntil) }}
                  </span>
                </NuxtLink>
              </li>
            </ul>
            <p v-else class="border-y border-line py-3 text-sm text-muted">None expire in the next 30 days.</p>
          </div>
        </div>
      </section>

      <!-- The period control scopes everything below it. -->
      <div class="sticky top-0 z-[2] -mx-1 mb-6 flex flex-wrap items-center gap-3 border-b border-line bg-bg px-1 py-2.5">
        <Segmented
          v-model="range"
          class="max-sm:w-full max-sm:[&_[data-part=item]]:px-1"
          size="xs"
          aria-label="Period"
          :options="[
            { label: '30 days', value: '30d' },
            { label: '90 days', value: '90d' },
            { label: '12 months', value: '12m' },
            { label: 'All time', value: 'all' },
          ]"
        />
        <span class="text-xs text-muted max-sm:sr-only">Showing {{ RANGE_LABEL[range] }}.</span>
        <Spinner v-if="pending" :size="13" />
      </div>

      <div :class="['transition-opacity', pending && 'opacity-60']">
        <section class="sk-card mb-5 p-4 sm:p-5" aria-label="Findings over time">
          <StackedColumns :title="`Findings released per ${data.unit}, by severity`" :data="chart" :series="sevSeries()" />
          <p class="mt-2 text-xs text-muted">Informational findings are only shown in the table.</p>
          <dl class="mt-6 grid grid-cols-2 gap-y-5 border-y border-line py-4 sm:grid-cols-4 sm:divide-x sm:divide-line">
            <div class="pr-1 sm:pr-5">
              <dt class="text-xs text-muted">Released</dt>
              <dd class="mt-1 text-xl font-semibold text-ink">{{ fmt(data.foundTotal) }}</dd>
            </div>
            <div class="px-1 sm:px-5">
              <dt class="text-xs text-muted">Resolved</dt>
              <dd class="mt-1 text-xl font-semibold text-ink">{{ fmt(data.resolvedTotal) }}</dd>
            </div>
            <div class="px-1 sm:px-5">
              <dt class="text-xs text-muted">Fixed on time</dt>
              <dd class="mt-1 text-xl font-semibold text-ink">{{ data.sla.overall.rate === null ? "—" : `${data.sla.overall.rate} %` }}</dd>
            </div>
            <div class="px-1 sm:px-5">
              <dt class="text-xs text-muted">Median time to fix</dt>
              <dd class="mt-1 text-xl font-semibold text-ink">{{ data.mttr.overall.medianDays === null ? "—" : `${days(data.mttr.overall.medianDays)} days` }}</dd>
            </div>
          </dl>
        </section>

        <section class="sk-card @container mb-5 scroll-mt-20 p-4 sm:p-5" aria-labelledby="h-sla">
          <h2 id="h-sla" class="sk-card-title mb-1">Time to fix</h2>
          <p class="mb-3 text-xs text-muted">
            “On time” covers findings that were due or closed in the period. Time to fix is counted from release to verified retest.
          </p>
          <div class="divide-y divide-line border-t border-line @[54rem]:hidden">
            <details v-for="row in deadlineRows" :key="row.severity ?? 'all'" class="group" :open="!row.severity">
              <summary class="flex cursor-pointer list-none flex-wrap items-center gap-2 py-3 text-sm">
                <SeverityBadge v-if="row.severity" :severity="row.severity" />
                <span v-else class="font-semibold">All severities</span>
                <span class="ml-auto text-xs tabular-nums text-muted">{{ row.sla.rate === null ? "None due" : `${row.sla.rate}% on time` }}</span>
                <Icon name="chevron-down" :size="15" class="text-muted group-open:rotate-180" />
              </summary>
              <dl class="mb-3 grid grid-cols-3 gap-3 rounded-lg bg-bg p-3 text-xs text-muted [&_dd]:mt-1 [&_dd]:text-sm [&_dd]:font-semibold [&_dd]:tabular-nums [&_dd]:text-ink">
                <div><dt>Time limit</dt><dd>{{ row.severity && workspace?.sla?.[row.severity] ? `${workspace.sla[row.severity]} days` : row.severity ? "None" : "Varies" }}</dd></div>
                <div><dt>On time</dt><dd>{{ row.sla.met }}</dd></div>
                <div><dt>Late</dt><dd>{{ row.sla.missed }}</dd></div>
                <div><dt>Fixed</dt><dd>{{ row.fixes.count }}</dd></div>
                <div><dt>Mean days</dt><dd>{{ days(row.fixes.meanDays) }}</dd></div>
                <div><dt>Median days</dt><dd>{{ days(row.fixes.medianDays) }}</dd></div>
              </dl>
            </details>
          </div>
          <div class="-mx-3 overflow-x-auto @max-[54rem]:hidden">
            <table aria-labelledby="h-sla" class="sk-table min-w-[760px]">
              <thead>
                <tr>
                  <th class="w-32">Severity</th>
                  <th class="w-24 text-right">Time limit</th>
                  <th class="w-20 text-right">On time</th>
                  <th class="w-20 text-right">Late</th>
                  <th class="w-48">% on time</th>
                  <th class="w-20 text-right">Fixed</th>
                  <th class="w-28 text-right">Mean days</th>
                  <th class="w-28 text-right">Median days</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="s in SEVERITIES" :key="s">
                  <td>
                    <span class="inline-flex items-center gap-2 text-ink-2"><span class="size-2.5 rounded-[2px]" :style="{ background: SEV_CHART[s] }" aria-hidden="true" />{{ SEVERITY_META[s].label }}</span>
                  </td>
                  <td class="text-right tabular-nums text-muted">{{ workspace?.sla?.[s] ? `${workspace.sla[s]} days` : "None" }}</td>
                  <td class="text-right tabular-nums">{{ data.sla.bySeverity[s].met }}</td>
                  <td :class="['text-right tabular-nums', data.sla.bySeverity[s].missed ? 'font-medium text-danger' : 'text-faint']">{{ data.sla.bySeverity[s].missed }}</td>
                  <td>
                    <span v-if="data.sla.bySeverity[s].rate !== null" class="flex items-center gap-2">
                      <span class="h-1 w-24 overflow-hidden rounded-full bg-sunken"><span class="block h-full rounded-full bg-ink-2/70" :style="{ width: `${data.sla.bySeverity[s].rate}%` }" /></span>
                      <span class="text-xs tabular-nums text-ink">{{ data.sla.bySeverity[s].rate }} %</span>
                    </span>
                    <span v-else class="text-xs text-faint">None due</span>
                  </td>
                  <td class="text-right tabular-nums">{{ data.mttr.bySeverity[s].count }}</td>
                  <td class="text-right tabular-nums">{{ days(data.mttr.bySeverity[s].meanDays) }}</td>
                  <td class="text-right tabular-nums">{{ days(data.mttr.bySeverity[s].medianDays) }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr class="font-medium">
                  <td class="h-11 px-3 text-ink">All</td>
                  <td />
                  <td class="px-3 text-right tabular-nums">{{ data.sla.overall.met }}</td>
                  <td :class="['px-3 text-right tabular-nums', data.sla.overall.missed ? 'text-danger' : 'text-faint']">{{ data.sla.overall.missed }}</td>
                  <td class="px-3 text-xs tabular-nums">{{ data.sla.overall.rate === null ? "" : `${data.sla.overall.rate} %` }}</td>
                  <td class="px-3 text-right tabular-nums">{{ data.mttr.overall.count }}</td>
                  <td class="px-3 text-right tabular-nums">{{ days(data.mttr.overall.meanDays) }}</td>
                  <td class="px-3 text-right tabular-nums">{{ days(data.mttr.overall.medianDays) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section :class="['mb-6 grid gap-5', data.sources && 'md:grid-cols-2']">
          <div v-if="data.sources" class="sk-card p-4 sm:p-5">
            <h2 class="sk-card-title mb-1">Finding sources</h2>
            <p class="mb-3 text-xs text-muted">Findings that passed QA in the period.</p>
            <BarList :items="sourceItems" name-width="12rem" empty="No findings passed QA in this period." />
          </div>
          <div class="sk-card p-4 sm:p-5">
            <h2 class="sk-card-title mb-1">Retests</h2>
            <p class="mb-3 text-xs text-muted">
              <template v-if="retestRate !== null">{{ retestRate }} % of retests confirmed the fix.</template>
              <template v-else>Retests recorded in the period.</template>
            </p>
            <BarList :items="retestItems" unit="retest" name-width="12rem" empty="No retests in this period." />
          </div>
        </section>
      </div>
    </template>
    <LoadingText v-else-if="pending">Loading the statistics…</LoadingText>
  </PageBody>
</template>

