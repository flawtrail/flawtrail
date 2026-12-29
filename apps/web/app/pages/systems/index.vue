<script setup lang="ts">
import { Button, EmptyState, Icon, Segmented, Select, Switch, Tag, TextField, Tooltip } from "@flawtrail/ui";
import { CRITICALITY_META, SYSTEM_KIND_META, type Criticality, type SystemKind } from "@flawtrail/core";

// The organisation's systems: who owns each one, what is open on it, when it
// was last tested. Owners can narrow it to their own.

useHead({ title: "Systems" });
const route = useRoute();
const router = useRouter();
const { me, can, isOwner, atCustomer } = useMe();
const { several: severalCustomers, choices: customerChoices } = useCustomers();
const { load } = useWorkspace();
if (severalCustomers.value) onMounted(() => void load().catch(() => null));

const show = ref<"all" | "mine">(route.query.mine === "1" || (isOwner.value && !atCustomer.value && route.query.mine !== "0") ? "mine" : "all");
const archived = ref(route.query.archived === "1");
const customer = ref(typeof route.query.customer === "string" ? route.query.customer : "all");
const customerOptions = computed(() => [{ value: "all", label: "All customers" }, ...customerChoices.value]);
const search = ref(typeof route.query.q === "string" ? route.query.q : "");
const q = ref(search.value);
let timer: ReturnType<typeof setTimeout> | undefined;
watch(search, (v) => {
  clearTimeout(timer);
  timer = setTimeout(() => (q.value = v.trim()), 200);
});

const query = computed(() => ({ customer: customer.value === "all" ? undefined : customer.value, mine: show.value === "mine" ? "1" : undefined, archived: archived.value ? "1" : undefined, q: q.value || undefined }));
const { shown, more, reset, query: shownQuery } = useShown();
watch(query, reset);
const { data, error, refresh, pending } = canFail(await useFetch("/api/systems", { query: computed(() => ({ ...query.value, take: shown.value })) }));
watch([query, shownQuery], ([v]) => void router.replace({ query: { ...shownQuery.value, ...(v.mine ? { mine: "1" } : isOwner.value ? { mine: "0" } : {}), ...(v.customer ? { customer: v.customer } : {}), ...(v.archived ? { archived: "1" } : {}), ...(v.q ? { q: v.q } : {}) } }));

const items = computed(() => data.value?.items ?? []);
const canManage = computed(() => data.value?.canManage ?? can("systems.manage"));
// The palette's "New system" lands here with ?new=1.
const creating = ref(false);
onMounted(() => {
  if (route.query.new === undefined) return;
  creating.value = canManage.value;
  void router.replace({ query: { ...route.query, new: undefined } });
});

const kind = (k: string) => SYSTEM_KIND_META[k as SystemKind] ?? { label: k, icon: "box" };
const crit = (c: string) => CRITICALITY_META[c as Criticality]?.label ?? c;
const mainOwner = <T extends { role: string }>(owners: T[]) => owners.find((o) => o.role === "owner") ?? owners[0]!;
const totalOpen = (s: { risk: { open: Record<string, number> } }) => Object.values(s.risk.open).reduce((a, b) => a + b, 0);
</script>

<template>
  <PageBody width="xl">
    <PageHeader title="Systems" :description="atCustomer ? 'Your systems and their open findings.' : 'Everything you test, with owners and open findings.'">
      <!-- Without their icons the two fit beside the title on a phone. -->
      <Button v-if="me?.asking?.may" :variant="canManage ? 'secondary' : 'primary'" icon="clipboard" class="max-sm:[&_svg]:hidden" @click="navigateTo('/ask')">Request a test</Button>
      <Button v-if="canManage" variant="primary" icon="plus" class="max-sm:[&_svg]:hidden" @click="creating = true">New system</Button>
    </PageHeader>

    <div class="flex flex-wrap items-center gap-2 pb-4">
      <Segmented
        v-if="!atCustomer"
        v-model="show"
        aria-label="Systems to show"
        :options="[
          { label: 'All systems', value: 'all' },
          { label: 'Mine', value: 'mine' },
        ]"
      />
      <Select v-if="severalCustomers" v-model="customer" :options="customerOptions" class="w-48" aria-label="Customer" />
      <div class="order-last w-full sm:order-none sm:ml-auto sm:w-64"><TextField v-model="search" icon="search" placeholder="Search name, key or tag" aria-label="Search systems" /></div>
      <div v-if="canManage" class="w-auto"><Switch v-model="archived" label="Archived" /></div>
    </div>

    <ul v-if="items.length" class="sk-card divide-y divide-line overflow-hidden @[69rem]/page:hidden">
      <li v-for="s in items" :key="s.id">
        <NuxtLink :to="`/systems/${s.id}`" class="grid items-center gap-3 p-4 hover:bg-hover md:grid-cols-2">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <Icon :name="kind(s.kind).icon" :size="17" class="shrink-0 text-accent" />
              <span class="text-base font-semibold [overflow-wrap:anywhere]">{{ s.name }}</span>
              <Icon v-if="s.mine" name="user-round-check" :size="15" title="You own this system" />
              <span v-if="s.archived" class="text-xs text-muted">Archived</span>
              <Icon name="chevron-right" class="ml-auto shrink-0 text-muted md:hidden" :size="16" />
            </div>
            <p class="mt-1 text-xs text-muted"><template v-if="s.customer">{{ s.customer.name }}, </template>{{ s.key }} · {{ kind(s.kind).label }} · {{ crit(s.criticality) }} criticality</p>
            <p class="mt-2 text-xs text-ink-2">{{ s.owners.map(o => o.name).join(", ") || "No owner" }}</p>
          </div>
          <div class="min-w-0 space-y-2">
            <SeverityBar v-if="totalOpen(s)" :counts="s.risk.open" />
            <p v-else class="text-xs text-success">No open findings</p>
            <div class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
              <span v-if="s.risk.overdue" class="font-semibold text-danger">{{ s.risk.overdue }} overdue</span>
              <span>{{ plural(s.engagements, "engagement") }}</span>
              <span>{{ s.lastTested ? "Last tested " + formatDate(s.lastTested, { day: "numeric", month: "short", year: "numeric" }) : "Never tested" }}</span>
              <span v-if="s.testAgain" class="font-medium text-warning">Due for a new test</span>
            </div>
          </div>
        </NuxtLink>
      </li>
    </ul>
    <div v-if="items.length" class="hidden @[69rem]/page:block">
      <table aria-label="Systems" class="sk-table sk-directory">
        <thead>
          <tr>
            <th class="w-full min-w-48">System</th>
            <th class="w-40">Type</th>
            <th class="w-24">Criticality</th>
            <th class="w-40">Owners</th>
            <th class="w-52">Open findings</th>
            <th class="w-20 text-right">Overdue</th>
            <th class="w-28">Last tested</th>
            <th class="w-24 text-right">Engagements</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in items" :key="s.id" :data-href="`/systems/${s.id}`" @click="navigateTo(`/systems/${s.id}`)">
            <td class="max-w-0">
              <NuxtLink :to="`/systems/${s.id}`" class="flex min-w-0 items-center gap-2" @click.stop>
                <span class="w-16 shrink-0 font-mono text-[0.75rem] font-medium text-ink-2 [overflow-wrap:anywhere]">{{ s.key }}</span>
                <span class="min-w-0"><span class="block font-medium text-ink [overflow-wrap:anywhere]">{{ s.name }}</span><span v-if="s.customer" class="block text-xs text-muted [overflow-wrap:anywhere]">{{ s.customer.name }}</span></span>
                <Tooltip v-if="s.mine" content="You own this system"><Icon name="user-round-check" :size="14" class="shrink-0 text-accent" /></Tooltip>
                <Tag v-if="s.archived" class="shrink-0">Archived</Tag>
              </NuxtLink>
            </td>
            <td>
              <span class="inline-flex items-center gap-1.5 whitespace-nowrap text-ink-2"><Icon :name="kind(s.kind).icon" :size="14" class="text-muted" />{{ kind(s.kind).label }}</span>
            </td>
            <td :class="s.criticality === 'critical' || s.criticality === 'high' ? 'font-medium text-ink' : 'text-muted'">{{ crit(s.criticality) }}</td>
            <td>
              <PersonCard v-if="s.owners.length" :person="mainOwner(s.owners)" class="flex items-center text-xs" @click.stop>
                <PersonNames :people="[mainOwner(s.owners), ...s.owners.filter((o) => o !== mainOwner(s.owners))]" :size="20" class="group-hover/person:underline" />
              </PersonCard>
              <span v-else class="text-xs text-warning">No owner</span>
            </td>
            <td>
              <SeverityBar v-if="totalOpen(s)" :counts="s.risk.open" />
              <span v-else class="text-xs text-faint">None</span>
            </td>
            <td :class="['text-right tabular-nums', s.risk.overdue ? 'font-semibold text-danger' : 'text-faint']">{{ s.risk.overdue }}</td>
            <td class="text-xs whitespace-nowrap text-muted">
              <template v-if="s.lastTested">{{ formatDate(s.lastTested, { day: "numeric", month: "short", year: "numeric" }) }}</template>
              <span v-else class="text-faint">Never</span>
              <span v-if="s.testAgain" class="block font-medium whitespace-normal text-warning">Due for a new test</span>
            </td>
            <td class="text-right tabular-nums text-ink-2">{{ s.engagements }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <ListMore v-if="items.length" :here="items.length" :total="data!.total" :pending="pending" @more="more" />
    <LoadFailed v-else-if="error" title="Couldn't load the systems" :again="refresh" />
    <EmptyState
      v-else-if="!pending"
      icon="server"
      :title="q ? `No systems match “${q}”` : customer !== 'all' ? 'No systems for this customer' : show === 'mine' ? 'You don\'t own any systems' : archived ? 'No archived systems' : canManage || can('systems.view_all') ? 'No systems yet' : 'No systems to show'"
      :description="q ? 'Search for the key, a part of the name or a tag.' : show === 'mine' ? 'A security lead can add you as an owner, or an owner can add you as a technical contact.' : !canManage ? 'You see the systems that you own and those in your engagements. A security lead can add you.' : 'Add the applications and networks you test, and their owners. Owners can follow the findings on their systems across all engagements.'"
    >
      <Button v-if="show === 'mine' && !q" size="sm" variant="secondary" @click="show = 'all'">Show all systems</Button>
      <Button v-else-if="canManage && !q && !archived" size="sm" variant="primary" icon="plus" @click="creating = true">New system</Button>
    </EmptyState>

    <SystemFormDialog v-model:open="creating" @saved="(id) => navigateTo(`/systems/${id}`)" />
  </PageBody>
</template>
