<script setup lang="ts">
import { CRITICALITY_META, MEMBER_ROLE_META, REMEDIATION_STATUSES, SCOPE_KIND_META, type Criticality, type MemberRole, type ScopeKind } from "@flawtrail/core";
import { Button, Icon, TextArea } from "@flawtrail/ui";
import type { FeedItem } from "~/components/engagement/EngActivity.vue";

// The engagement at a glance. The team sees where the work stands (QA
// pipeline, severity, checklists, scope); owners see what was delivered to
// them and how its remediation is going.

const { engagement: e, refresh } = useEngagement();
const { can, atCustomer } = useMe();
/** Somebody who sees every system, such as management, doesn't own what they read about. */
const everySystem = computed(() => can("systems.view_all") && !atCustomer.value);
const base = computed(() => `/engagements/${e.value.id}`);
const full = computed(() => e.value.access.view === "full");
const findingHref = (fid: string) => (full.value ? `${base.value}/findings/${fid}` : `/findings/${fid}`);

interface ListFinding { id: string; ref: string | null; title: string; severity: string; status: string | null; dueAt: string | null; overdue: boolean; system: { key: string; name: string } | null }
const [feed, own] = await Promise.all([
  useFetch<{ items: FeedItem[] }>(() => `/api/engagements/${e.value.id}/activity`, { key: `engagement-activity-${e.value.id}`, default: () => ({ items: [] }) }),
  useFetch<{ items: ListFinding[] }>(() => `/api/engagements/${e.value.id}/findings`, {
    key: `engagement-overview-findings-${e.value.id}`,
    default: () => ({ items: [] }),
    immediate: !full.value,
  }),
]);
const { data: activity } = mustLoad(feed);
const { data: mine } = mustLoad(own);

// ── Summary (inline edit for the lead) ──
const editing = ref(false);
const summary = ref("");
const saving = ref(false);
function edit() {
  summary.value = e.value.summary;
  editing.value = true;
}
async function save() {
  saving.value = true;
  try {
    await api(`/api/engagements/${e.value.id}`, { method: "PATCH", body: { summary: summary.value } });
    editing.value = false;
    await refresh();
  } finally {
    saving.value = false;
  }
}

// ── QA pipeline ──
const pipeline = computed(() => {
  const f = e.value.findings;
  const steps = [
    { key: "triage", label: "Triage", count: f.triage, to: `${base.value}/triage`, hint: "Submitted by agents and scanners, waiting to be accepted" },
    { key: "draft", label: "Draft", count: f.draft, to: `${base.value}/findings?state=draft,changes_requested`, hint: "Being written, or sent back by QA" },
    { key: "in_review", label: "In review", count: f.inReview, to: `${base.value}/findings?state=in_review`, hint: "Waiting for a QA reviewer" },
    { key: "ready", label: "Ready", count: f.ready, to: `${base.value}/findings?state=ready`, hint: "Passed QA, included in the report" },
  ];
  if (e.value.deliveredAt) steps.push({ key: "open", label: "Open", count: f.open, to: `${base.value}/findings?status=open,in_progress,ready_for_retest`, hint: "Released and not fixed yet" });
  return steps;
});
const severityTotal = computed(() => Object.values(e.value.findings.severity).reduce((a, b) => a + b, 0));

// ── Side facts ──
const dates = computed(() => {
  const s = e.value.startDate, en = e.value.endDate;
  if (!s && !en) return "Not scheduled";
  const f = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" });
  return `${s ? f(s) : "?"} – ${en ? f(en) : "?"}`;
});
const roleOrder: MemberRole[] = ["lead", "tester", "reviewer", "agent", "observer"];
const lead = computed(() => team.value.find((m) => m.role === "lead"));
const team = computed(() => [...e.value.team].sort((a, b) => roleOrder.indexOf(a.role as MemberRole) - roleOrder.indexOf(b.role as MemberRole)));
const inScope = computed(() => e.value.scope.filter((s) => s.inScope));
const outOfScope = computed(() => e.value.scope.filter((s) => !s.inScope));
const critLabel = (c: string) => CRITICALITY_META[c as Criticality]?.label ?? c;

// ── Owners: their findings by remediation status ──
const byStatus = computed(() =>
  REMEDIATION_STATUSES.map((s) => ({ status: s, meta: remediationMeta(s), count: mine.value.items.filter((f) => f.status === s).length })).filter((x) => x.count),
);
const openMine = computed(() => mine.value.items.filter((f) => f.status && !remediationMeta(f.status).closed));
</script>

<template>
  <PageBody width="xl">
    <div class="grid gap-x-6 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,28%)] xl:gap-x-12">
      <!-- Main column -->
      <div class="flex min-w-0 flex-col gap-10">
        <p v-if="!full && e.deliveredAt" class="flex items-center gap-2 text-sm text-ink-2">
          <Icon name="badge-check" :size="16" class="text-success" />
          The report was delivered on {{ formatDate(e.deliveredAt, { day: "numeric", month: "long", year: "numeric" }) }}.<template v-if="!everySystem"> These are the findings on your systems.</template>
        </p>

        <EngAgain v-if="e.again?.due.length" :engagement-id="e.id" :again="e.again" />

        <section aria-labelledby="ov-summary">
          <div class="mb-2 flex items-center justify-between gap-3">
            <h2 id="ov-summary" class="text-sm font-semibold text-ink">Summary</h2>
            <Button v-if="e.access.canManage && !editing" variant="ghost" size="xs" icon="pencil-line" @click="edit">Edit</Button>
          </div>
          <div v-if="editing" class="flex flex-col gap-2">
            <TextArea v-model="summary" aria-label="Summary" :rows="4" autosize autofocus placeholder="What's being tested, why, and anything the team should know." @keydown.meta.enter="save" @keydown.ctrl.enter="save" @keydown.esc="editing = false" />
            <div class="flex justify-end gap-2">
              <Button variant="ghost" size="sm" @click="editing = false">Cancel</Button>
              <Button variant="primary" size="sm" :loading="saving" @click="save">Save summary</Button>
            </div>
          </div>
          <p v-else-if="e.summary" class="max-w-prose whitespace-pre-line text-sm leading-relaxed text-ink-2">{{ e.summary }}</p>
          <p v-else class="text-sm text-faint">{{ e.access.canManage ? "No summary yet. Describe what is being tested and why." : "No summary." }}</p>
        </section>

        <EngAsked v-if="e.asked" :asked="e.asked" />
        <EngLastTime v-if="e.lastTime" :last="e.lastTime" />

        <!-- The team: QA pipeline and severity -->
        <section v-if="full" aria-labelledby="ov-findings">
          <div class="mb-3 flex items-center justify-between gap-3">
            <h2 id="ov-findings" class="text-sm font-semibold text-ink">Findings</h2>
            <NuxtLink :to="`${base}/findings`" class="text-xs font-medium text-muted hover:text-ink">All findings</NuxtLink>
          </div>
          <ol class="grid grid-cols-2 border-y border-line sm:flex" aria-label="Findings by QA state">
            <li v-for="(s, i) in pipeline" :key="s.key" class="relative min-w-0 sm:flex-1">
              <NuxtLink
                :to="s.to"
                :title="s.hint"
                class="group flex h-full flex-col gap-0.5 px-3 py-3 max-sm:px-0 hover:bg-hover xl:px-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
              >
                <span :class="['text-xl font-semibold tabular-nums leading-tight', s.count ? (s.key === 'triage' ? 'text-accent' : 'text-ink') : 'text-faint']">{{ s.count }}</span>
                <span class="text-xs text-muted group-hover:text-ink-2">{{ s.label }}</span>
              </NuxtLink>
              <Icon v-if="i < pipeline.length - 1" name="chevron-right" :size="14" class="absolute right-0 top-1/2 hidden -translate-y-1/2 translate-x-1/2 text-faint sm:block" aria-hidden="true" />
            </li>
          </ol>
          <div class="mt-4">
            <SeverityBar v-if="severityTotal" :counts="e.findings.severity" show-info size="md" />
            <p v-else class="text-sm text-faint">No findings written yet.</p>
          </div>
        </section>

        <!-- Owners: their findings -->
        <section v-else aria-labelledby="ov-yours">
          <div class="mb-3 flex items-center justify-between gap-3">
            <h2 id="ov-yours" class="text-sm font-semibold text-ink">{{ everySystem ? "Findings" : "Your findings" }}</h2>
            <NuxtLink v-if="mine.items.length" :to="`${base}/findings`" class="text-xs font-medium text-muted hover:text-ink">All findings</NuxtLink>
          </div>
          <template v-if="mine.items.length">
            <div class="mb-4 flex flex-wrap gap-x-6 gap-y-2">
              <span v-for="s in byStatus" :key="s.status" class="inline-flex items-center gap-2 text-sm">
                <RemediationBadge :status="s.status" />
                <span class="font-semibold tabular-nums text-ink">{{ s.count }}</span>
              </span>
            </div>
            <table v-if="openMine.length" aria-label="Open findings" class="sk-table">
              <thead class="sr-only"><tr><th>Severity</th><th>Finding</th><th>Status</th><th>Due date</th></tr></thead>
              <tbody>
                <tr v-for="f in openMine" :key="f.id" data-href @click="navigateTo(findingHref(f.id))">
                  <td class="w-[1%]"><SeverityBadge :severity="f.severity" /></td>
                  <td class="max-w-0 max-sm:py-2">
                    <NuxtLink :to="findingHref(f.id)" class="flex min-w-0 gap-x-2 hover:underline max-sm:flex-col sm:items-center" @click.stop>
                      <RefTag :value="f.ref" class="shrink-0" /><span class="text-ink [overflow-wrap:anywhere]">{{ f.title }}</span>
                    </NuxtLink>
                    <DueDate class="sm:hidden" :due-at="f.dueAt" :status="f.status" />
                  </td>
                  <td class="hidden w-[1%] sm:table-cell"><RemediationBadge :status="f.status" /></td>
                  <td class="hidden w-[1%] text-right sm:table-cell"><DueDate :due-at="f.dueAt" :status="f.status" /></td>
                </tr>
              </tbody>
            </table>
            <p v-else class="text-sm text-muted">{{ everySystem ? "All findings are closed." : "All findings on your systems are closed." }}</p>
          </template>
          <p v-else class="text-sm text-faint">{{ everySystem ? "No findings in this engagement." : "No findings on your systems in this engagement." }}</p>
        </section>

        <section aria-labelledby="ov-activity">
          <h2 id="ov-activity" class="mb-2 text-sm font-semibold text-ink">Activity</h2>
          <EngActivity :items="activity.items" :finding-href="findingHref" :limit="10" />
        </section>
      </div>

      <!-- Side column -->
      <aside class="flex min-w-0 flex-col gap-8 text-sm">
        <dl class="grid grid-cols-[104px_minmax(0,1fr)] gap-x-3 gap-y-2.5">
          <dt class="text-muted">Testing window</dt>
          <dd class="tabular-nums text-ink-2">{{ dates }}</dd>
          <dt class="text-muted">Type</dt>
          <dd class="text-ink-2">{{ engagementTypeMeta(e.type).label }}</dd>
          <template v-if="e.vendor">
            <dt class="text-muted">Tested by</dt>
            <dd class="text-ink-2">{{ e.vendor.name }}</dd>
          </template>
          <template v-if="e.label">
            <dt class="text-muted">Classification</dt>
            <dd><LabelChip :label="e.label.replace(/-/g, ' ')" /></dd>
          </template>
          <template v-if="e.deliveredAt">
            <dt class="text-muted">Delivered</dt>
            <dd class="text-ink-2">{{ formatDate(e.deliveredAt, { day: "numeric", month: "short", year: "numeric" }) }}</dd>
          </template>
        </dl>

        <section aria-labelledby="ov-systems">
          <h2 id="ov-systems" class="mb-2 text-sm font-semibold text-ink">Systems</h2>
          <ul v-if="e.systems.length" class="flex flex-col gap-3">
            <li v-for="s in e.systems" :key="s.id" class="min-w-0">
              <div class="flex items-baseline gap-2">
                <NuxtLink :to="`/systems/${s.id}`" class="flex min-w-0 flex-1 items-baseline gap-2 hover:underline">
                  <span class="font-mono text-[0.75rem] font-medium text-ink-2">{{ s.key }}</span>
                  <span class="truncate text-ink">{{ s.name }}</span>
                </NuxtLink>
                <span class="shrink-0 text-xs text-muted" :title="`Criticality: ${CRITICALITY_META[s.criticality as Criticality]?.description ?? s.criticality}`">{{ critLabel(s.criticality) }}</span>
              </div>
              <p class="mt-0.5 text-xs text-muted">
                <template v-if="s.owners.length">Owners: <template v-for="(o, i) in s.owners" :key="partyKey(o)">{{ !i ? "" : i === s.owners.length - 1 ? " and " : ", " }}<PersonCard :person="o" class="hover:text-ink hover:underline">{{ o.name }}</PersonCard></template></template>
                <template v-else>{{ e.customer ? `${e.customer.name} hasn't added an owner` : "No owner" }}</template>
              </p>
            </li>
          </ul>
          <p v-else class="text-faint">
            No systems yet.
            <NuxtLink v-if="e.access.canManage" :to="`${base}/scope`" class="sk-link">Add systems under Scope</NuxtLink>
          </p>
        </section>

        <section v-if="full" aria-labelledby="ov-team">
          <div class="mb-2 flex items-center justify-between">
            <h2 id="ov-team" class="text-sm font-semibold text-ink">Team</h2>
            <NuxtLink v-if="e.access.canManage" :to="`${base}/settings#team`" class="text-xs font-medium text-muted hover:text-ink">Edit</NuxtLink>
          </div>
          <ul class="flex flex-col gap-2">
            <li v-for="m in team" :key="m.id" class="flex min-w-0 items-center justify-between gap-2">
              <PersonCard :person="m" />
              <span class="shrink-0 text-xs text-muted">{{ MEMBER_ROLE_META[m.role as MemberRole]?.label ?? m.role }}</span>
            </li>
          </ul>
        </section>
        <section v-else-if="lead" aria-labelledby="ov-contact">
          <h2 id="ov-contact" class="mb-2 text-sm font-semibold text-ink">Contact</h2>
          <PersonCard :person="lead" />
          <p class="mt-1 text-xs text-muted">Engagement lead.<template v-if="can('comments.write')"> For questions about a finding, use the discussion on that finding.</template></p>
        </section>

        <section v-if="full" aria-labelledby="ov-scope">
          <div class="mb-2 flex items-center justify-between">
            <h2 id="ov-scope" class="text-sm font-semibold text-ink">Scope</h2>
            <NuxtLink :to="`${base}/scope`" class="text-xs font-medium text-muted hover:text-ink">{{ e.access.canManage ? "Edit" : "Open" }}</NuxtLink>
          </div>
          <template v-if="e.scope.length">
            <ul class="flex flex-col gap-1.5">
              <li v-for="s in inScope.slice(0, 5)" :key="s.id" class="flex min-w-0 items-center gap-2" :title="SCOPE_KIND_META[s.kind as ScopeKind]?.label">
                <Icon :name="SCOPE_KIND_META[s.kind as ScopeKind]?.icon ?? 'box'" :size="13" class="shrink-0 text-faint" />
                <span class="truncate font-mono text-[0.75rem] text-ink-2">{{ s.value }}</span>
              </li>
            </ul>
            <p class="mt-2 text-xs text-muted">{{ plural(inScope.length, "target") }} in scope{{ outOfScope.length ? `, ${outOfScope.length} out of scope` : "" }}</p>
          </template>
          <p v-else class="text-faint">No targets yet.</p>
        </section>

        <section v-if="full && e.checklists.length" aria-labelledby="ov-checklists">
          <div class="mb-2 flex items-center justify-between">
            <h2 id="ov-checklists" class="text-sm font-semibold text-ink">Checklists</h2>
            <NuxtLink :to="`${base}/checklists`" class="text-xs font-medium text-muted hover:text-ink">Open</NuxtLink>
          </div>
          <ul class="flex flex-col gap-3">
            <li v-for="c in e.checklists" :key="c.id">
              <p class="truncate text-ink-2" :title="c.name">{{ c.name }}</p>
              <div class="mt-1.5 flex items-center gap-2">
                <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken" role="progressbar" :aria-valuenow="c.done" :aria-valuemax="c.total" :aria-label="`${c.done} of ${c.total} checked`">
                  <div class="h-full rounded-full bg-accent" :style="{ width: `${c.total ? (c.done / c.total) * 100 : 0}%` }" />
                </div>
                <span class="text-xs tabular-nums text-muted">{{ c.done }}/{{ c.total }}</span>
              </div>
              <p v-if="c.failed" class="mt-0.5 text-xs text-danger">{{ plural(c.failed, "check") }} failed</p>
            </li>
          </ul>
        </section>

        <section aria-labelledby="ov-reports">
          <div class="mb-1 flex items-center justify-between">
            <h2 id="ov-reports" class="text-sm font-semibold text-ink">Report</h2>
            <NuxtLink :to="`${base}/report`" class="text-xs font-medium text-muted hover:text-ink">{{ full ? "Open the report" : "Read" }}</NuxtLink>
          </div>
          <EngReportVersions :engagement-id="e.id" :reports="e.reports" :password="e.pdf.protected" />
        </section>
        <PluginPanels v-if="!e.pluginsExcluded" at="engagement" :place="{ engagementId: e.id }" :full="full" @changed="refresh" />
      </aside>
    </div>
  </PageBody>
</template>
