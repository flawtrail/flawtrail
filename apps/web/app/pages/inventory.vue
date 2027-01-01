<script setup lang="ts">
import { Icon, Sheet } from "@flawtrail/ui";
import type { ListQuery } from "~/utils/inventory";

// The asset inventory: the networks, addresses and domains of one customer in a column of their own, and beside it the
// list or one asset. The column stays as it is when only what is beside it changes.

const route = useRoute();
useHead({ title: () => $t("inventory.title") });

const onList = () => route.path === "/inventory";
/** The customer that was open last, for whoever opens the inventory from the menu. */
const last = useCookie<string | null>("sk-inventory", { sameSite: "lax", maxAge: 400 * 24 * 3600 });
const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const ask = shallowRef<{ asset?: string; customer?: string; last?: string; space?: string; net?: string }>(
  typeof route.params.id === "string" ? { asset: route.params.id } : { customer: text(route.query.customer), last: last.value ?? undefined, space: text(route.query.space), net: text(route.query.net) },
);
const { data, refresh: reload } = mustLoad(await useFetch("/api/inventory", { query: ask, key: "inventory" }));
const side = computed(() => data.value as InventorySide);
const customer = computed(() => side.value.customer);
watch(customer, (c) => c && (last.value = c), { immediate: true });
/** Everything beside the page becomes this customer's, and whoever asks for it waits until it is. */
async function turnTo(whose: string | null | undefined, next: typeof ask.value) {
  if (!whose || whose === customer.value) return;
  if (ask.value.customer !== whose) ask.value = next;
  await reload({ dedupe: "defer" });
}
watch(() => route.query.customer, (c) => void turnTo(text(c), { customer: text(c), space: text(route.query.space), net: text(route.query.net) }));

const { data: found, refresh: recount } = await useFetch("/api/inventory/views", { query: computed(() => ({ customer: customer.value ?? "own" })), immediate: !!customer.value, lazy: true, default: () => ({ items: [] }) });
const views = computed(() => (found.value?.items ?? []) as SavedView[]);

// ── The tree ──
const children = ref<Record<string, NetNode[]>>({});
const opened = ref(new Set<string>());
watch(
  side,
  (now, before) => {
    // Another customer has other networks. After a refresh the ones that are open stay open.
    if (now.customer !== before?.customer) (children.value = {}), (opened.value = new Set());
    Object.assign(children.value, now.open);
    for (const k of Object.keys(now.open)) opened.value.add(k);
  },
  { immediate: true },
);
async function load(space: string, net: string) {
  const { items } = await api<{ items: NetNode[] }>("/api/inventory/networks", { query: { customer: customer.value, space, net }, errorTitle: $t("inventory.side.failed") });
  children.value[`${space} ${net}`] = items;
}
async function toggle(space: string, net: string) {
  const key = `${space} ${net}`;
  if (opened.value.has(key)) return void opened.value.delete(key);
  if (!children.value[key]) await load(space, net);
  opened.value.add(key);
}
async function refresh() {
  await Promise.all([reload(), recount()]);
  await Promise.all([...opened.value].filter((k) => !(k in side.value.open)).map((k) => { const [space, net] = k.split(" "); return load(space!, net!).catch(() => null); }));
}

// ── What is chosen ──
const list = useLastList();
const straight = ref<ListQuery | null>(null);
const chosen = computed<ListQuery>(() => {
  if (onList()) return listQuery(route.query);
  if (list.value?.customer === customer.value) return list.value!.query;
  return straight.value ?? { customer: customer.value ?? undefined };
});
provideInventory({
  side, customer, views, refresh, children, toggle, opened, chosen,
  // An address that doesn't say whose list it is means the one they left.
  opens: (q) => turnTo(q.customer ?? (list.value && sameList(list.value.query, q) ? list.value.customer : null), { customer: q.customer ?? list.value?.customer ?? undefined, space: q.space, net: q.net }),
  stands: async (at) => {
    await turnTo(at.customer, { asset: at.id });
    if (list.value?.customer === customer.value) return;
    const { spaces = [], public: internet } = side.value.overview ?? {};
    const top = (internet?.id === at.space ? internet : spaces.find((s) => s.id === at.space))?.nets.find((n) => isIn(at.key, n.net));
    straight.value = {
      customer: customer.value ?? undefined,
      ...(at.type === "domain" ? { registered: at.registered, tab: "domains" }
        : top ? { space: at.space!, net: top.net }
        : at.type === "ip" && internet?.id === at.space ? hostedBy(at.space!, at.provider, at.region)
        : spaces.length > 1 && spaces.some((s) => s.id === at.space) ? { space: at.space! } : {}),
    };
  },
});

const showSide = ref(false);
watch(() => route.fullPath, () => (showSide.value = false));
const nameOf = computed(() => placeName(chosen.value, side.value) || $t("inventory.side.all"));
const whose = computed(() => side.value.customers.find((c) => c.id === customer.value)?.name || $t("inventory.side.own"));
</script>

<template>
  <div class="flex h-full min-h-0">
    <nav v-if="side.overview && route.path !== '/inventory/graph'" class="sk-scroll hidden w-[15rem] shrink-0 overflow-y-auto border-r border-line bg-panel md:block xl:w-[16.5rem]" :aria-label="$t('inventory.side.label')">
      <InventorySide />
    </nav>
    <div class="flex min-w-0 flex-1 flex-col">
      <!-- On a phone the networks open over the page. -->
      <button v-if="side.overview && route.path !== '/inventory/graph'" type="button" class="flex min-h-11 items-center gap-2 border-b border-line bg-panel px-4 text-left text-sm hover:bg-hover md:hidden" aria-haspopup="dialog" :aria-expanded="showSide" @click="showSide = true">
        <Icon name="network" :size="15" class="text-muted" />
        <span class="min-w-0 flex-1 truncate"><span class="font-medium text-ink">{{ whose }}</span><span class="ml-2 text-muted">{{ nameOf }}</span></span>
        <span class="sr-only">{{ $t("inventory.side.open") }}</span>
        <Icon name="chevron-down" :size="15" class="text-muted" />
      </button>
      <div class="min-h-0 flex-1 [--sk-arrive-from:0px]"><NuxtPage /></div>
    </div>
    <Sheet v-model:open="showSide" side="left" :title="$t('inventory.side.open')" width-class="w-[min(88vw,340px)]"><InventorySide /></Sheet>
  </div>
</template>
