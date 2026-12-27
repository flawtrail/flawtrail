<script setup lang="ts">
import { Button, Dialog, EmptyState, Icon, Menu, Segmented, toast, type MenuEntry } from "@flawtrail/ui";
import { CRITICALITY_META, OWNER_ROLE_META, SYSTEM_KIND_META, everyMonths, type Criticality, type OwnerRole, type SystemKind } from "@flawtrail/core";

// One system: who owns it, what is open on it, and every engagement that
// tested it. Owners see released findings only; work in progress stays with
// the team until the report is delivered.

const route = useRoute();
const id = computed(() => String(route.params.id));
const { can, atCustomer } = useMe();
const { data, error, refresh } = await useFetch(() => `/api/systems/${id.value}`, { key: `system-${id.value}` });
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 404, statusMessage: error.value.statusMessage ?? "That system doesn't exist, or it isn't yours to see." });
const s = computed(() => data.value!);
useHead(() => ({ title: s.value ? `${s.value.key} ${s.value.name}` : "System" }));

const kind = computed(() => SYSTEM_KIND_META[s.value.kind as SystemKind] ?? { label: s.value.kind, icon: "box" });
const crit = computed(() => CRITICALITY_META[s.value.criticality as Criticality]);
const OPEN = ["open", "in_progress", "ready_for_retest"];
const show = ref<"open" | "all">("open");
const findings = computed(() => (show.value === "open" ? s.value.findings.filter((f) => f.status && OPEN.includes(f.status)) : s.value.findings));
const openTotal = computed(() => Object.values(s.value.risk.open).reduce((a, b) => a + b, 0));
const resolved = computed(() => s.value.findings.filter((f) => f.status === "resolved").length);

const editing = ref(false);
const moving = ref(false);
const { any: anyCustomer, manage: managesCustomers } = useCustomers();
const confirming = ref(false);
const archiving = ref(false);
const changingOwners = ref(false);
const moveValues = computed(() => ({ id: s.value.id, key: s.value.key, name: s.value.name, customerId: s.value.customer?.id ?? null }));

async function archive() {
  archiving.value = true;
  try {
    const r = await api<{ archived?: boolean; deleted?: boolean }>(`/api/systems/${id.value}`, { method: "DELETE" });
    confirming.value = false;
    if (r.deleted) {
      toast.success(`Deleted ${s.value.key}.`);
      await navigateTo("/systems");
    } else {
      toast.success(`Archived ${s.value.key}. Its history stays.`);
      await refresh();
    }
  } finally {
    archiving.value = false;
  }
}
async function restore() {
  await api(`/api/systems/${id.value}`, { method: "PATCH", body: { archived: false } });
  toast.success(`Restored ${s.value.key}.`);
  await refresh();
}

const menu = computed<MenuEntry[]>(() => {
  const m: MenuEntry[] = [];
  if (can("insights.view")) m.push({ label: "Export findings as CSV", icon: "file-down", onSelect: () => window.open(`/api/insights/export?system=${id.value}&released=1`, "_blank") });
  if (managesCustomers.value && anyCustomer.value) m.push({ label: "Move to another customer…", icon: "arrow-right-left", onSelect: () => (moving.value = true) });
  if (s.value.access.canManage) {
    if (m.length) m.push({ separator: true });
    m.push(s.value.archived ? { label: "Restore system", icon: "archive-restore", onSelect: restore } : { label: "Archive system…", icon: "archive", danger: true, onSelect: () => (confirming.value = true) });
  }
  return m;
});

const dataLabelText = computed(() => {
  const l = s.value.dataLabel.replace(/[-_]/g, " ");
  return l.charAt(0).toUpperCase() + l.slice(1);
});
const asking = computed(() => {
  const last = s.value.tested.last;
  if (!s.value.access.canAsk || s.value.archived) return null;
  return last ? { label: "Test again", icon: "rotate-ccw", to: `/ask?again=${last.id}&system=${id.value}` } : { label: "Ask for a test", icon: "clipboard", to: `/ask?system=${id.value}` };
});
/** How often it is tested, and the day of the next one. */
const rhythm = computed(() => {
  const { months, nextBy } = s.value.tested;
  if (!months) return "";
  return nextBy ? `Tested ${everyMonths(months).toLowerCase()}, next by ${formatDate(nextBy, { day: "numeric", month: "long", year: "numeric" })}.` : `Tested ${everyMonths(months).toLowerCase()}.`;
});
// Findings of engagements still under way reach this page when the report is delivered.
const underway = computed(() => s.value.engagements.filter((e) => ["active", "reporting"].includes(e.status)));
const hasHistory = computed(() => s.value.engagements.length > 0 || s.value.findings.length > 0);
const window_ = (e: { startDate: string | null; endDate: string | null }) => {
  if (!e.startDate && !e.endDate) return "Not scheduled";
  const f = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" });
  return `${e.startDate ? formatDate(e.startDate, { day: "numeric", month: "short" }) : "?"} – ${e.endDate ? f(e.endDate) : "?"}`;
};
</script>

<template>
  <PageBody width="xl">
    <NuxtLink to="/systems" class="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><Icon name="chevron-left" :size="15" />Systems</NuxtLink>

    <header class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 pb-6">
      <div class="min-w-0">
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 class="text-[1.375rem] font-semibold leading-tight tracking-[-0.015em] text-ink">{{ s.name }}</h1>
          <span class="font-mono text-sm font-medium text-muted">{{ s.key }}</span>
          <span v-if="s.archived" class="rounded-xs bg-sunken px-1.5 py-0.5 text-xs text-muted">Archived</span>
        </div>
        <dl class="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-ink-2">
          <div v-if="s.customer" class="flex items-center gap-1.5"><dt class="sr-only">Customer</dt><Icon name="building-2" :size="14" class="text-muted" /><dd><NuxtLink :to="`/customers/${s.customer.id}`" class="font-medium hover:text-ink hover:underline">{{ s.customer.name }}</NuxtLink></dd></div>
          <div class="flex items-center gap-1.5"><dt class="sr-only">Kind</dt><Icon :name="kind.icon" :size="14" class="text-muted" /><dd>{{ kind.label }}</dd></div>
          <div class="flex items-center gap-1.5" :title="crit?.description">
            <dt class="text-muted">Criticality</dt>
            <dd :class="s.criticality === 'critical' || s.criticality === 'high' ? 'font-medium text-ink' : ''">{{ crit?.label ?? s.criticality }}</dd>
          </div>
          <div v-if="s.environment" class="flex items-center gap-1.5"><dt class="text-muted">Environment</dt><dd>{{ s.environment }}</dd></div>
          <div v-if="s.dataLabel" class="flex items-center gap-1.5"><dt class="text-muted">Data</dt><dd>{{ dataLabelText }}</dd></div>
          <div v-if="s.url" class="flex min-w-0 items-center gap-1.5">
            <dt class="sr-only">Address</dt>
            <dd class="min-w-0"><a v-if="/^https?:\/\//i.test(s.url)" :href="s.url" target="_blank" rel="noopener noreferrer" class="inline-flex max-w-full items-center gap-1 truncate font-mono text-[0.75rem] text-muted hover:text-ink">{{ s.url.replace(/^https?:\/\//i, "") }}<Icon name="external-link" :size="12" /></a><span v-else class="block truncate font-mono text-[0.75rem]">{{ s.url }}</span></dd>
          </div>
        </dl>
      </div>
      <div class="flex items-center gap-2">
        <Button v-if="asking" size="sm" :variant="s.tested.again ? 'primary' : 'secondary'" :icon="asking.icon" @click="navigateTo(asking.to)">{{ asking.label }}</Button>
        <Button v-if="s.access.canManage" size="sm" variant="secondary" icon="pencil-line" @click="editing = true">Edit</Button>
        <Menu v-if="menu.length" :items="menu" placement="bottom-end">
          <Button size="sm" variant="ghost" square icon="ellipsis" aria-label="More actions" />
        </Menu>
      </div>
    </header>

    <p v-if="s.description" class="-mt-2 mb-8 max-w-3xl text-sm whitespace-pre-line text-ink-2">{{ s.description }}</p>

    <div class="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div class="flex min-w-0 flex-col gap-10">
        <section aria-labelledby="h-risk">
          <h2 id="h-risk" class="sr-only">Risk</h2>
          <dl class="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
            <div class="flex flex-col gap-0.5 bg-bg px-4 py-3">
              <dt class="order-2 text-xs text-muted">Open</dt>
              <dd class="order-1 text-[1.375rem] font-semibold leading-tight tabular-nums text-ink">{{ openTotal }}</dd>
            </div>
            <div class="flex flex-col gap-0.5 bg-bg px-4 py-3">
              <dt class="order-2 text-xs text-muted">Overdue</dt>
              <dd :class="['order-1 text-[1.375rem] font-semibold leading-tight tabular-nums', s.risk.overdue ? 'text-danger' : 'text-ink']">{{ s.risk.overdue }}</dd>
            </div>
            <div class="flex flex-col gap-0.5 bg-bg px-4 py-3">
              <dt class="order-2 text-xs text-muted">Risk accepted</dt>
              <dd class="order-1 text-[1.375rem] font-semibold leading-tight tabular-nums text-ink">{{ s.risk.accepted }}</dd>
            </div>
            <div class="flex flex-col gap-0.5 bg-bg px-4 py-3">
              <dt class="order-2 text-xs text-muted">Resolved</dt>
              <dd class="order-1 text-[1.375rem] font-semibold leading-tight tabular-nums text-ink">{{ resolved }}</dd>
            </div>
          </dl>
          <SeverityBar v-if="openTotal" :counts="s.risk.open" size="md" class="mt-3" />
        </section>

        <section aria-labelledby="h-findings">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-3">
            <h2 id="h-findings" class="text-sm font-semibold text-ink">Findings</h2>
            <Segmented
              v-model="show"
              size="xs"
              :options="[
                { label: 'Open', value: 'open' },
                { label: 'All released', value: 'all' },
              ]"
            />
          </div>
          <div v-if="findings.length" class="@container">
            <ul class="sk-card divide-y divide-line @[44rem]:hidden">
              <li v-for="f in findings" :key="f.id">
                <NuxtLink :to="`/findings/${f.id}`" class="block rounded-lg p-4 hover:bg-hover">
                  <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <SeverityBadge :severity="f.severity" />
                    <RefTag :value="f.fullRef ?? f.ref" muted />
                    <RemediationBadge :status="f.status" />
                  </div>
                  <p class="my-2 text-sm font-semibold text-ink [overflow-wrap:anywhere]">{{ f.title }}</p>
                  <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                    <span v-if="f.status === 'risk_accepted' && f.riskUntil">Until {{ formatDate(f.riskUntil) }}</span>
                    <DueDate v-else :due-at="f.dueAt" :status="f.status" />
                    <PersonNames v-if="f.fixers.length" :people="f.fixers" />
                    <span v-else>Unassigned</span>
                  </div>
                </NuxtLink>
              </li>
            </ul>
            <table class="sk-table sk-directory @max-[44rem]:hidden">
              <thead>
                <tr>
                  <th class="w-10"><span class="sr-only">Severity</span></th>
                  <th>Finding</th>
                  <th class="w-32">Status</th>
                  <th class="w-32">Deadline</th>
                  <th class="w-36">Fixers</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="f in findings" :key="f.id" :data-href="`/findings/${f.id}`" @click="navigateTo(`/findings/${f.id}`)">
                  <td><SeverityBadge :severity="f.severity" variant="square" /></td>
                  <td class="max-w-0">
                    <NuxtLink :to="`/findings/${f.id}`" class="flex min-w-0 flex-col-reverse items-start gap-1 py-2.5 outline-none focus-visible:underline" @click.stop>
                      <RefTag :value="f.fullRef ?? f.ref" muted />
                      <span class="font-medium text-ink [overflow-wrap:anywhere]">{{ f.title }}</span>
                    </NuxtLink>
                  </td>
                  <td><RemediationBadge :status="f.status" /></td>
                  <td>
                    <span v-if="f.status === 'risk_accepted' && f.riskUntil" class="text-xs whitespace-nowrap text-muted" :title="`Risk accepted until ${fullDate(f.riskUntil)}`">Until {{ formatDate(f.riskUntil) }}</span>
                    <DueDate v-else :due-at="f.dueAt" :status="f.status" />
                  </td>
                  <td class="max-w-0"><PersonNames :people="f.fixers" class="text-sm" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="border-y border-line py-4 text-sm text-muted">
            {{ show === "open" ? "Nothing open on this system." : "No findings released on this system yet." }}
            <button v-if="show === 'open' && s.findings.length" type="button" class="text-ink-2 underline-offset-2 hover:underline" @click="show = 'all'">Show all released findings</button>
          </p>
          <p v-if="underway.length" class="mt-2 flex items-center gap-1.5 text-xs text-muted">
            <Icon name="info" :size="13" />Findings from {{ underway.map((e) => e.code).join(" and ") }} appear here once the report is delivered.
          </p>
        </section>

        <section aria-labelledby="h-history">
          <h2 id="h-history" class="mb-3 text-sm font-semibold text-ink">Engagement history</h2>
          <ol v-if="s.engagements.length" class="relative ml-1.5 border-l border-line">
            <li v-for="e in s.engagements" :key="e.id" class="relative pb-5 pl-5 last:pb-0">
              <span :class="['absolute -left-[5px] top-1.5 size-[9px] rounded-full ring-4 ring-bg', e.status === 'active' || e.status === 'reporting' ? 'bg-accent' : e.status === 'planned' ? 'border border-line-strong bg-bg' : 'bg-line-strong']" aria-hidden="true" />
              <NuxtLink :to="`/engagements/${e.id}`" class="group block outline-none">
                <span class="flex flex-wrap items-baseline gap-x-2.5">
                  <RefTag :value="e.code" />
                  <span class="text-sm font-medium text-ink group-hover:underline group-focus-visible:underline">{{ e.title }}</span>
                </span>
                <span class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                  <EngagementStatusBadge :status="e.status" size="xs" />
                  <LockedMark v-if="e.locked" />
                  <span>{{ engagementTypeMeta(e.type).label }}</span>
                  <span>{{ window_(e) }}</span>
                  <span v-if="e.deliveredAt">Delivered {{ formatDate(e.deliveredAt, { day: "numeric", month: "short", year: "numeric" }) }}</span>
                </span>
              </NuxtLink>
            </li>
          </ol>
          <p v-else class="text-sm text-muted">Not tested yet. Engagements that include this system show up here.</p>
        </section>
      </div>

      <aside class="flex min-w-0 flex-col gap-8">
        <section aria-labelledby="h-tested">
          <h2 id="h-tested" class="mb-2 text-sm font-semibold text-ink">Last tested</h2>
          <p v-if="s.tested.last" class="text-sm text-ink-2">{{ formatDate(s.tested.last.deliveredAt, { day: "numeric", month: "long", year: "numeric" }) }}, <NuxtLink :to="`/engagements/${s.tested.last.id}`" class="text-accent hover:underline">{{ s.tested.last.code }}</NuxtLink></p>
          <p v-else class="text-sm text-muted">No test of it has been delivered yet.</p>
          <p v-if="s.tested.again" class="mt-1.5 flex items-start gap-1.5 text-sm text-warning"><Icon name="calendar-clock" :size="14" class="mt-0.5 shrink-0" />{{ againText("It", s.tested.nextBy!, s.tested.again) }}</p>
          <p v-else-if="rhythm" class="mt-1 text-xs text-muted">{{ rhythm }}</p>
        </section>

        <section aria-labelledby="h-owners">
          <div class="mb-2 flex items-baseline justify-between">
            <h2 id="h-owners" class="text-sm font-semibold text-ink">Owners</h2>
            <button v-if="s.access.canManage || s.access.canAddTechnical" type="button" class="text-xs text-muted hover:text-ink" @click="changingOwners = true">{{ s.access.canManage ? "Change" : "Add somebody" }}</button>
          </div>
          <ul v-if="s.owners.length" class="flex flex-col gap-3">
            <li v-for="o in s.owners" :key="partyKey(o)">
              <PersonCard :person="o" class="flex items-start gap-2.5">
                <PersonAvatar :person="o" :size="28" aria-hidden="true" />
                <span class="min-w-0">
                  <span class="flex items-baseline gap-2">
                    <span class="text-sm font-medium text-ink [overflow-wrap:anywhere] group-hover/person:underline">{{ o.name }}</span>
                    <span :class="['shrink-0 text-xs', o.role === 'owner' ? 'text-ink-2' : 'text-muted']" :title="OWNER_ROLE_META[o.role as OwnerRole]?.description">{{ o.role === "owner" ? "Owner" : "Technical" }}</span>
                  </span>
                  <span v-if="o.title || o.kind === 'group'" class="block text-xs text-muted [overflow-wrap:anywhere]">{{ o.title || "Group" }}</span>
                </span>
              </PersonCard>
            </li>
          </ul>
          <p v-else-if="atCustomer" class="text-sm text-muted">Nobody in particular.</p>
          <p v-else-if="s.customer" class="text-sm text-muted">Nobody in particular. Whoever follows the fixes at {{ s.customer.name }} gets the findings.</p>
          <p v-else class="text-sm text-warning">Nobody owns this system, so findings on it have nobody to fix them or accept risk.</p>
          <p v-if="s.mine" class="mt-3 flex items-center gap-1.5 text-xs text-accent"><Icon name="user-round-check" :size="13" />You're on this system.</p>
        </section>

        <section v-if="s.tags.length" aria-labelledby="h-tags">
          <h2 id="h-tags" class="mb-2 text-sm font-semibold text-ink">Tags</h2>
          <ul class="flex flex-wrap gap-1.5">
            <li v-for="t in s.tags" :key="t">
              <NuxtLink :to="`/systems?q=${encodeURIComponent(t)}`" class="inline-block rounded-xs bg-sunken px-1.5 py-0.5 text-xs text-ink-2 hover:bg-hover">{{ t }}</NuxtLink>
            </li>
          </ul>
        </section>
      </aside>
    </div>

    <SystemFormDialog v-if="s.access.canManage" v-model:open="editing" :system="s" @saved="refresh()" />
    <SystemOwnersDialog v-if="s.access.canManage || s.access.canAddTechnical" v-model:open="changingOwners" :system="s" :all="s.access.canManage" @saved="refresh()" />
    <CustomerMoveDialog v-if="managesCustomers" v-model:open="moving" :system="moveValues" @moved="refresh()" />

    <Dialog v-model:open="confirming" :title="hasHistory ? `Archive ${s.key}?` : `Delete ${s.key}?`" size="sm">
      <p class="text-sm text-ink-2">
        <template v-if="hasHistory">It disappears from lists and can't be added to new engagements. Its findings and engagements keep pointing at it, and you can restore it later.</template>
        <template v-else>Nothing has been tested on it yet, so it's removed for good.</template>
      </p>
      <template #footer>
        <Button variant="ghost" @click="confirming = false">Cancel</Button>
        <Button variant="danger" :loading="archiving" @click="archive">{{ hasHistory ? "Archive" : "Delete" }}</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
