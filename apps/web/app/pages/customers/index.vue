<script setup lang="ts">
import { Button, EmptyState, Icon, Switch, Tag, TextField } from "@flawtrail/ui";
import type { SeverityCounts } from "@flawtrail/core";

// Everybody the organisation tests for, with what is going on and what is
// still open at each. A colleague who works for some of them sees only those.

definePageMeta({ middleware: [(to) => customersGate(to)] });
const at = useCustomersAt();
useHead({ title: "Customers" });

interface Row { id: string; key: string; name: string; archived: boolean; people: number; systems: number; running: number; engagements: number; lastDelivered: string | null; open: SeverityCounts; overdue: number }
const archived = ref(false);
const { data, error, refresh, pending } = canFail(await useFetch<{ canManage: boolean; items: Row[] }>("/api/customers", { query: computed(() => ({ archived: archived.value ? "1" : "0" })), default: () => ({ canManage: false, items: [] }) }));

const search = ref("");
const items = computed(() => {
  const q = search.value.trim().toLowerCase();
  return q ? data.value.items.filter((c) => c.name.toLowerCase().includes(q) || c.key.toLowerCase().includes(q)) : data.value.items;
});
const totalOpen = (c: Row) => Object.values(c.open).reduce((a, b) => a + b, 0);
const delivered = (c: Row) => (c.lastDelivered ? formatDate(c.lastDelivered, { day: "numeric", month: "short", year: "numeric" }) : null);

const creating = ref(false);
const route = useRoute();
const router = useRouter();
// The palette's "New customer" lands here with ?new=1.
onMounted(() => {
  if (route.query.new === undefined) return;
  creating.value = data.value.canManage;
  void router.replace({ query: {} });
});
</script>

<template>
  <AppPage title="Customers" description="The organisations you test for. Each customer only sees what you deliver to them.">
    <template #actions>
      <Button v-if="data.canManage" variant="primary" icon="plus" @click="creating = true">New customer</Button>
    </template>

    <div v-if="data.items.length || archived" class="flex flex-wrap items-center gap-3 pb-4">
      <div class="w-full sm:w-64"><TextField v-model="search" icon="search" placeholder="Search name or key" aria-label="Search customers" /></div>
      <Switch v-model="archived" label="Archived" />
    </div>

    <template v-if="items.length">
      <ul class="sk-card divide-y divide-line overflow-hidden @[56rem]/page:hidden">
        <li v-for="c in items" :key="c.id">
          <NuxtLink :to="`${at}/${c.id}`" class="grid gap-2 p-4 hover:bg-hover">
            <span class="flex items-baseline gap-2">
              <span class="text-base font-semibold text-ink [overflow-wrap:anywhere]">{{ c.name }}</span>
              <span class="font-mono text-xs text-muted">{{ c.key }}</span>
              <Icon name="chevron-right" class="ml-auto shrink-0 self-center text-muted" :size="16" />
            </span>
            <SeverityBar v-if="totalOpen(c)" :counts="c.open" />
            <span class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <span v-if="c.overdue" class="font-semibold text-danger">{{ c.overdue }} overdue</span>
              <span>{{ c.running ? `${plural(c.running, "test")} in progress` : c.engagements ? "No tests in progress" : "Not tested yet" }}</span>
              <span>{{ plural(c.systems, "system") }}</span>
              <span>{{ c.people ? plural(c.people, "person", "people") : "No accounts" }}</span>
            </span>
          </NuxtLink>
        </li>
      </ul>
      <table class="sk-table sk-directory hidden @[56rem]/page:table">
        <thead>
          <tr>
            <th class="w-full">Customer</th>
            <th class="w-52">Open findings</th>
            <th class="w-20 text-right">Overdue</th>
            <th class="w-24 text-right">In progress</th>
            <th class="w-20 text-right">Systems</th>
            <th class="w-20 text-right">People</th>
            <th class="w-32">Last delivered</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in items" :key="c.id" data-href @click="navigateTo(`${at}/${c.id}`)">
            <td class="max-w-0">
              <NuxtLink :to="`${at}/${c.id}`" class="flex min-w-0 items-baseline gap-2.5 outline-none focus-visible:underline" @click.stop>
                <span class="font-medium text-ink [overflow-wrap:anywhere]">{{ c.name }}</span>
                <span class="font-mono text-xs text-muted">{{ c.key }}</span>
                <Tag v-if="c.archived" class="shrink-0">Archived</Tag>
              </NuxtLink>
            </td>
            <td><SeverityBar v-if="totalOpen(c)" :counts="c.open" /><span v-else class="text-xs text-faint">None</span></td>
            <td :class="['text-right tabular-nums', c.overdue ? 'font-semibold text-danger' : 'text-faint']">{{ c.overdue }}</td>
            <td :class="['text-right tabular-nums', c.running ? 'text-ink-2' : 'text-faint']">{{ c.running }}</td>
            <td class="text-right tabular-nums text-ink-2">{{ c.systems }}</td>
            <td :class="['text-right tabular-nums', c.people ? 'text-ink-2' : 'text-faint']">{{ c.people }}</td>
            <td class="whitespace-nowrap text-xs text-muted">{{ delivered(c) ?? "Never" }}</td>
          </tr>
        </tbody>
      </table>
    </template>
    <LoadFailed v-else-if="error" title="Couldn't load the customers" :again="refresh" />
    <EmptyState
      v-else-if="!pending"
      icon="building-2"
      :title="search ? `No customer matches “${search}”` : archived ? 'No archived customers' : data.canManage ? 'No customers yet' : 'No customers assigned to you'"
      :description="search ? 'Search for a part of the name or the key.' : archived ? 'Archived customers are listed here.' : data.canManage ? 'Add the organisations you test for. Their systems, engagements, findings and people are kept separate, and customers never see each other.' : 'Ask a security lead to give you access to the customers you test for.'"
    >
      <Button v-if="data.canManage && !search && !archived" variant="primary" icon="plus" @click="creating = true">New customer</Button>
    </EmptyState>

    <CustomerFormDialog v-model:open="creating" @saved="(id) => navigateTo(`${at}/${id}`)" />
  </AppPage>
</template>
