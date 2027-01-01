<script setup lang="ts">
import { Avatar, Button, Dialog, Menu, toast, type MenuEntry } from "@flawtrail/ui";
import { cleanUpWords, type SeverityCounts } from "@flawtrail/core";

// One customer: its engagements and systems, who can sign in from there, and
// which colleagues work for it.

definePageMeta({ middleware: [(to) => customersGate(to)] });
const at = useCustomersAt();
const { views } = usePlugins();
const route = useRoute();
const id = computed(() => String(route.params.id));

interface Person { id: string; name: string; title: string; role: string }
interface Customer {
  id: string; key: string; name: string; contactName: string; contactEmail: string; notes: string; archived: boolean;
  /** Null: the organisation's own time counts. */
  cleanUpMonths: number | null; cleanUpWhat: string[]; cleanUpElsewhere: { months: number; what: string[] };
  theme: { id: string; name: string } | null;
  people: (Person & { isActive: boolean })[];
  staff: Person[];
  /** How many assets go when it is deleted. Only for whoever can delete it. */
  assets: number;
  access: { canManage: boolean; canPlan: boolean; canAddSystems: boolean; canManagePeople: boolean; canDelete: boolean };
}
interface Engagement { id: string; code: string; title: string; type: string; status: string; startDate: string | null; endDate: string | null; deliveredAt: string | null; locked: boolean; findings: { severity: SeverityCounts; total: number } }
interface System { id: string; key: string; name: string; kind: string; risk: { open: SeverityCounts; overdue: number } }
const [customer, engagementList, systemList] = await Promise.all([
  useFetch<Customer>(() => `/api/customers/${id.value}`, { key: `customer-${id.value}` }),
  useFetch<{ items: Engagement[]; total: number }>("/api/engagements", { key: `customer-engagements-${id.value}`, query: { customer: id, status: "all", by: "status", take: 50 }, default: () => ({ items: [], total: 0 }) }),
  useFetch<{ items: System[]; total: number }>("/api/systems", { key: `customer-systems-${id.value}`, query: { customer: id, take: 50 }, default: () => ({ items: [], total: 0 }) }),
]);
const { data, refresh } = mustLoad(customer);
const { data: engagements, refresh: refreshEngagements } = mustLoad(engagementList);
const { data: systems, refresh: refreshSystems } = mustLoad(systemList);
const c = computed(() => data.value!);
useHead(() => ({ title: c.value?.name ?? "Customer" }));
const { me, refresh: refreshMe } = useMe();
const { load } = useWorkspace();
const again = () => Promise.all([refresh(), refreshEngagements(), refreshSystems()]);

const editing = ref(false);
const moving = ref(false);
const planning = ref(false);
const adding = ref(false);
const deleting = ref(false);
const timing = ref(false);
/** What is deleted of its old engagements, and after how long. */
const cleanUp = computed(() => {
  const { cleanUpMonths, cleanUpWhat, cleanUpElsewhere: org } = c.value;
  const [months, what] = cleanUpMonths === null ? [org.months, org.what] : [cleanUpMonths, cleanUpWhat];
  return `${months ? `${plural(months, "month")} after delivery: ${cleanUpWords(what).toLowerCase()}.` : "Nothing is deleted automatically."}${cleanUpMonths === null && org.months ? " Organisation default." : ""}`;
});

async function archive(value: boolean) {
  await api(`/api/customers/${id.value}`, { method: "PATCH", body: { archived: value } });
  toast.success(value ? `Archived ${c.value.name}` : `Restored ${c.value.name}`, value ? { description: "You can't create new engagements for it. People there can still sign in and see their reports. To stop that, deactivate them under People." } : undefined);
  await Promise.all([again(), refreshMe(), load(true)]);
}
/** A great many assets go a part at a time, for as long as the dialog is open. */
const gone = ref<number | null>(null);
/** The customer is still here, and the dialog says how many assets are left. */
async function stay() {
  await again();
  gone.value = null;
}
async function remove() {
  if (gone.value !== null) return;
  const total = c.value.assets;
  gone.value = 0;
  try {
    for (;;) {
      const { ok, left } = await api<{ ok: boolean; left: number }>(`/api/customers/${id.value}`, { method: "DELETE" });
      if (ok) break;
      gone.value = Math.max(0, total - left);
      if (!deleting.value) return await stay();
    }
  } catch {
    // Said already.
    return await stay();
  }
  toast.success(`Deleted ${c.value.name}`);
  await Promise.all([refreshMe(), load(true)]);
  await navigateTo(at);
}
const menu = computed<MenuEntry[]>(() => {
  const a = c.value.access;
  if (!a.canManage) return [];
  return [
    ...(c.value.archived ? [] : [{ label: "Move to this customer…", icon: "arrow-right-left", description: "Existing systems and engagements", onSelect: () => (moving.value = true) }, { separator: true as const }]),
    c.value.archived ? { label: "Restore", icon: "archive-restore", onSelect: () => archive(false) } : { label: "Archive", icon: "archive", onSelect: () => archive(true) },
    ...(a.canDelete ? [{ label: "Delete…", icon: "trash-2", danger: true, onSelect: () => (deleting.value = true) }] : []),
  ];
});
const totalOpen = (s: System) => Object.values(s.risk.open).reduce((a, b) => a + b, 0);
const when = (e: Engagement) => {
  const f = (d: string, year = false) => formatDate(d, { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });
  if (e.deliveredAt) return `Delivered ${f(e.deliveredAt, true)}`;
  return e.startDate && e.endDate ? `${f(e.startDate)} – ${f(e.endDate, true)}` : e.startDate ? `From ${f(e.startDate, true)}` : "Not scheduled";
};
</script>

<template>
  <AppPage :back="{ to: at, label: 'Customers' }">
    <template #header>
      <header class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 pb-8">
        <div class="min-w-0">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 class="text-[1.375rem] font-semibold leading-tight tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">{{ c.name }}</h1>
            <span class="font-mono text-sm font-medium text-muted">{{ c.key }}</span>
            <span v-if="c.archived" class="rounded-xs bg-sunken px-1.5 py-0.5 text-xs text-muted">Archived</span>
          </div>
          <dl v-if="c.contactName || c.contactEmail || c.theme" class="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-ink-2">
            <div v-if="c.contactName || c.contactEmail" class="flex items-center gap-1.5">
              <dt class="text-muted">Contact</dt>
              <dd class="[overflow-wrap:anywhere]">{{ c.contactName }} <a v-if="c.contactEmail" :href="`mailto:${c.contactEmail}`" class="text-muted hover:text-ink hover:underline">{{ c.contactEmail }}</a></dd>
            </div>
            <div v-if="c.theme" class="flex items-center gap-1.5"><dt class="text-muted">Report theme</dt><dd>{{ c.theme.name }}</dd></div>
          </dl>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <LinkButton v-for="{ plugin, view } in views('customer')" :key="plugin.id + view.id" :to="'/plugins/' + plugin.id + '/' + view.id + '?customer=' + c.id" :icon="view.icon" size="sm" variant="secondary">{{ view.title }}</LinkButton>
          <Button v-if="c.access.canManage" size="sm" variant="secondary" icon="pencil-line" @click="editing = true">Edit</Button>
          <Button v-if="c.access.canPlan && !c.archived" size="sm" variant="primary" icon="plus" @click="planning = true">New engagement</Button>
          <Menu v-if="menu.length" :items="menu" placement="bottom-end" width="w-72"><Button size="sm" variant="ghost" square icon="ellipsis" aria-label="More actions" /></Menu>
        </div>
      </header>
    </template>

    <div class="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div class="flex min-w-0 flex-col gap-10">
        <section aria-labelledby="h-engagements">
          <div class="mb-2 flex items-baseline justify-between gap-3">
            <h2 id="h-engagements" class="text-sm font-semibold text-ink">Engagements</h2>
            <NuxtLink v-if="engagements.items.length" :to="`/engagements?status=all&customer=${c.id}`" class="text-xs text-muted hover:text-ink">View all</NuxtLink>
          </div>
          <ul v-if="engagements.items.length" class="sk-card divide-y divide-line overflow-hidden">
            <li v-for="e in engagements.items" :key="e.id">
              <NuxtLink :to="`/engagements/${e.id}`" class="grid items-center gap-x-6 gap-y-2 px-4 py-3 hover:bg-hover sm:grid-cols-[minmax(0,1fr)_16rem]">
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ e.title }}</span>
                  <span class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <RefTag :value="e.code" muted />
                    <EngagementStatusBadge :status="e.status" size="xs" />
                    <LockedMark v-if="e.locked" />
                    <span>{{ when(e) }}</span>
                  </span>
                </span>
                <SeverityBar v-if="e.findings.total" :counts="e.findings.severity" />
                <span v-else class="text-xs text-faint">No findings yet</span>
              </NuxtLink>
            </li>
          </ul>
          <p v-else class="border-y border-line py-4 text-sm text-muted">
            No engagements for {{ c.name }} yet.
            <template v-if="c.access.canManage && !c.archived">Already tested something for them? <button type="button" class="text-ink-2 underline underline-offset-2 hover:text-ink" @click="moving = true">Move existing engagements here</button>.</template>
          </p>
        </section>

        <section aria-labelledby="h-systems">
          <div class="mb-2 flex items-baseline justify-between gap-3">
            <h2 id="h-systems" class="text-sm font-semibold text-ink">Systems</h2>
            <button v-if="c.access.canAddSystems && !c.archived" type="button" class="text-xs text-muted hover:text-ink" @click="adding = true">Add system</button>
          </div>
          <ul v-if="systems.items.length" class="sk-card divide-y divide-line overflow-hidden">
            <li v-for="s in systems.items" :key="s.id">
              <NuxtLink :to="`/systems/${s.id}`" class="grid items-center gap-x-6 gap-y-2 px-4 py-3 hover:bg-hover sm:grid-cols-[minmax(0,1fr)_16rem]">
                <span class="flex min-w-0 items-baseline gap-2.5"><span class="font-mono text-xs text-muted">{{ s.key }}</span><span class="text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ s.name }}</span></span>
                <SeverityBar v-if="totalOpen(s)" :counts="s.risk.open" />
                <span v-else class="text-xs text-faint">No open findings</span>
              </NuxtLink>
            </li>
          </ul>
          <p v-else class="border-y border-line py-4 text-sm text-muted">No systems yet.</p>
        </section>

        <section v-if="c.notes" aria-labelledby="h-notes">
          <h2 id="h-notes" class="mb-2 text-sm font-semibold text-ink">Notes</h2>
          <p class="max-w-3xl text-sm whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{{ c.notes }}</p>
          <p class="mt-2 text-xs text-muted">Only visible to your organisation.</p>
        </section>
      </div>

      <aside class="flex min-w-0 flex-col gap-8">
        <section aria-labelledby="h-people">
          <div class="mb-2 flex items-baseline justify-between">
            <h2 id="h-people" class="text-sm font-semibold text-ink">People at {{ c.name }}</h2>
            <NuxtLink v-if="c.access.canManagePeople && !c.archived" :to="`/settings/people?new=${c.id}`" class="shrink-0 text-xs text-muted hover:text-ink">Add</NuxtLink>
          </div>
          <ul v-if="c.people.length" class="flex flex-col gap-3">
            <li v-for="p in c.people" :key="p.id" :class="!p.isActive && 'sk-past grayscale'">
              <PersonCard :person="p" class="flex items-start gap-2.5">
                <Avatar :name="p.name" :size="28" />
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-ink [overflow-wrap:anywhere] group-hover/person:underline">{{ p.name }}</span>
                  <span class="block text-xs text-muted [overflow-wrap:anywhere]">{{ p.isActive ? p.title || p.role : "Deactivated" }}</span>
                </span>
              </PersonCard>
            </li>
          </ul>
          <template v-else>
            <p class="text-sm text-muted">No accounts yet. People you add can see delivered reports and work on remediation.</p>
            <LinkButton v-if="c.access.canManagePeople && !c.archived" :to="`/settings/people?new=${c.id}`" size="sm" variant="secondary" icon="user-plus" class="mt-3">Add person</LinkButton>
          </template>
        </section>

        <section v-if="c.access.canManage && !me?.demo" aria-labelledby="h-old">
          <div class="mb-2 flex items-baseline justify-between">
            <h2 id="h-old" class="text-sm font-semibold text-ink">Data retention</h2>
            <button type="button" class="shrink-0 text-xs text-muted hover:text-ink" @click="timing = true">Edit</button>
          </div>
          <p class="text-sm text-muted">{{ cleanUp }}</p>
        </section>

        <section aria-labelledby="h-staff">
          <h2 id="h-staff" class="mb-2 text-sm font-semibold text-ink">Your team</h2>
          <ul v-if="c.staff.length" class="mb-3 flex flex-col gap-3">
            <li v-for="p in c.staff" :key="p.id">
              <PersonCard :person="p" class="flex items-start gap-2.5">
                <Avatar :name="p.name" :size="28" />
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-ink [overflow-wrap:anywhere] group-hover/person:underline">{{ p.name }}</span>
                  <span class="block text-xs text-muted [overflow-wrap:anywhere]">{{ p.title || p.role }}</span>
                </span>
              </PersonCard>
            </li>
          </ul>
          <p class="text-sm text-muted">{{ c.staff.length ? "And everybody" : "Everybody" }} in your organisation with access to all customers.</p>
        </section>
      </aside>
    </div>

    <CustomerFormDialog v-model:open="editing" :customer="c" @saved="refresh()" />
    <CustomerCleanUpDialog v-model:open="timing" :customer="c" @saved="refresh()" />
    <CustomerMoveDialog v-model:open="moving" :to="c.id" @moved="again()" />
    <EngNewEngagementDialog v-if="c.access.canPlan" v-model:open="planning" :customer="c.id" />
    <SystemFormDialog v-if="c.access.canAddSystems" v-model:open="adding" :customer="c.id" @saved="refreshSystems()" />
    <Dialog v-model:open="deleting" :title="`Delete ${c.name}?`" size="sm">
      <p class="text-sm text-ink-2" aria-live="polite">{{ gone ? $t("inventory.settings.customer.deleting", { done: formatNumber(gone), total: formatNumber(c.assets) }) : c.assets ? $t("inventory.settings.customer.deletes", { count: c.assets }) : "It has no systems, engagements or people, so nothing else is deleted." }}</p>
      <template #footer>
        <Button variant="ghost" @click="deleting = false">Cancel</Button>
        <Button variant="danger" :loading="gone !== null" @click="remove">Delete</Button>
      </template>
    </Dialog>
  </AppPage>
</template>
