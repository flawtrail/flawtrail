<script setup lang="ts">
import { Icon, Menu, type MenuEntry } from "@flawtrail/ui";

// Beside the list: whose inventory it is, its networks, its addresses on the internet by who hosts them, its domains,
// and the views that were saved.

const { side, customer, views, chosen, refresh } = useInventory();
const { mayChange, remove } = useSavedViews();
const edited = shallowRef<SavedView>();
const editing = ref(false);
function edit(v: SavedView) {
  edited.value = v;
  editing.value = true;
}
const o = computed(() => side.value.overview!);
const whose = computed(() => side.value.customers.find((c) => c.id === customer.value));
const customers = computed<MenuEntry[]>(() =>
  side.value.customers.map((c) => ({
    label: c.name || $t("inventory.side.own"),
    icon: c.id === "own" ? "house" : "building-2",
    description: c.count ? $t("inventory.list.assets", { count: c.count }) : $t("inventory.list.nothing"),
    checked: c.id === customer.value,
    onSelect: () => navigateTo(listPath({ customer: c.id })),
  })),
);
const to = (q: ListQuery) => listPath({ customer: customer.value ?? undefined, ...q });
/** One row is chosen at most: the one that the list is about. */
const is = (q: ListQuery) => !chosen.value.view && PLACE.every((k) => (chosen.value[k] ?? "") === (q[k] ?? ""));
const all = computed(() => o.value.counts.hosts + o.value.counts.domains + o.value.counts.applications + o.value.counts.networks);
/** Providers that are used in more than one place get a line of their own, with the places under it. */
const providers = computed(() => {
  const { id, hosted } = o.value.public;
  const by = new Map<string, { q: ListQuery; name: string; count: number; regions: { q: ListQuery; region: string; count: number }[] }>();
  for (const h of hosted) {
    const p = by.get(h.provider) ?? { q: hostedBy(id!, h.provider), name: h.name || $t("inventory.side.noHost"), count: 0, regions: [] };
    p.count += h.count;
    p.regions.push({ q: hostedBy(id!, h.provider, h.region), region: h.region, count: h.count });
    by.set(h.provider, p);
  }
  return [...by.values()];
});
const FEW = 8;
const allDomains = ref(false);
/** What to press for those that aren't here. */
const MORE = "flex min-h-8 items-center pr-4 pl-[2.5625rem] text-left text-muted hover:text-ink max-md:min-h-11";
const domains = computed(() => (allDomains.value || o.value.domains.length <= FEW + 1 ? o.value.domains : o.value.domains.filter((d, i) => i < FEW || is({ registered: d.domain }))));
</script>

<template>
  <div class="pb-6 text-sm">
    <Menu v-if="side.customers.length > 1" :items="customers" width="w-64">
      <button type="button" class="flex h-14 w-full items-center gap-2.5 border-b border-line px-4 text-left hover:bg-hover">
        <Icon :name="customer === 'own' ? 'house' : 'building-2'" :size="16" class="text-muted" />
        <span class="min-w-0 truncate font-semibold text-ink"><span class="sr-only">{{ $t("inventory.side.customer") }}: </span>{{ whose?.name || $t("inventory.side.own") }}</span>
        <Icon name="chevron-down" :size="15" class="text-muted" />
      </button>
    </Menu>
    <p v-else class="flex h-14 items-center gap-2.5 border-b border-line px-4 font-semibold text-ink"><Icon :name="customer === 'own' ? 'house' : 'building-2'" :size="16" class="text-muted" /><span class="truncate">{{ whose?.name || $t("inventory.side.own") }}</span></p>

    <div class="pt-3">
      <InventorySideRow :to="to({})" :active="is({})" icon="layers" :label="$t('inventory.side.all')" :count="all" />
    </div>

    <section v-if="o.spaces.length" aria-labelledby="inv-networks" class="pt-4">
      <h2 id="inv-networks" class="flex items-center gap-2.5 px-4 pb-1.5 font-semibold text-ink"><Icon name="network" :size="15" class="text-muted" />{{ $t("inventory.side.networks") }}</h2>
      <template v-for="s in o.spaces" :key="s.id">
        <!-- With one network there is nothing to tell apart. With more, the same address can be in each. -->
        <InventorySideRow v-if="o.spaces.length > 1" :to="to({ space: s.id })" :active="is({ space: s.id })" :label="s.name" :count="s.hosts" />
        <InventoryBranch :space="s.id" :nodes="s.nets" :depth="0" />
        <NuxtLink v-if="s.more" :to="to({ space: s.id, tab: 'subnets' })" :class="MORE">{{ $t("inventory.side.moreSubnets", { count: s.more }) }}</NuxtLink>
      </template>
    </section>

    <section v-if="o.public.count" aria-labelledby="inv-public" class="pt-4">
      <h2 id="inv-public" class="flex items-center gap-2.5 px-4 pb-1.5 font-semibold text-ink"><Icon name="cloud" :size="15" class="text-muted" />{{ $t("inventory.side.public") }}</h2>
      <InventoryBranch v-if="o.public.nets.length" :space="o.public.id!" :nodes="o.public.nets" :depth="0" />
      <template v-for="p in providers" :key="p.q.provider">
        <InventorySideRow v-if="p.regions.length === 1" :to="to(p.regions[0]!.q)" :active="is(p.regions[0]!.q)" :label="p.name" :hint="p.regions[0]!.region" :count="p.count" />
        <template v-else>
          <InventorySideRow :to="to(p.q)" :active="is(p.q)" :label="p.name" :count="p.count" />
          <InventorySideRow v-for="r in p.regions" :key="r.region" under :to="to(r.q)" :active="is(r.q)" :label="r.region || $t('inventory.side.noRegion')" :count="r.count" />
        </template>
      </template>
      <NuxtLink v-if="o.public.more" :to="to({ space: o.public.id!, sort: 'provider' })" :class="MORE">{{ $t("inventory.side.more", { count: o.public.more }) }}</NuxtLink>
    </section>

    <section v-if="o.domains.length" aria-labelledby="inv-domains" class="pt-4">
      <h2 id="inv-domains" class="flex items-center gap-2.5 px-4 pb-1.5 font-semibold text-ink"><Icon name="globe" :size="15" class="text-muted" />{{ $t("inventory.side.domains") }}</h2>
      <InventorySideRow v-for="d in domains" :key="d.domain" :to="to({ registered: d.domain, tab: 'domains' })" :active="is({ registered: d.domain })" :label="d.domain" mono :count="d.count + (d.id ? 1 : 0)" />
      <button v-if="domains.length < o.domains.length" type="button" :class="MORE" @click="allDomains = true">{{ $t("inventory.side.more", { count: o.domains.length - domains.length + o.moreDomains }) }}</button>
      <NuxtLink v-else-if="o.moreDomains" :to="to({ tab: 'domains' })" :class="MORE">{{ $t("inventory.side.more", { count: o.moreDomains }) }}</NuxtLink>
    </section>

    <section aria-labelledby="inv-views" class="mt-4 border-t border-line pt-4">
      <h2 id="inv-views" class="flex items-center gap-2.5 px-4 pb-1.5 font-semibold text-ink"><Icon name="bookmark" :size="15" class="text-muted" />{{ $t("inventory.side.views") }}</h2>
      <template v-for="v in views" :key="v.id">
        <InventorySideRow :to="viewPath(v, customer)" :active="chosen.view === v.id" :label="viewName(v)" :count="v.count" zero>
          <template v-if="mayChange(v)" #more>
            <Menu :items="[{ label: $t('app.common.edit'), icon: 'pencil-line', onSelect: () => edit(v) }, { label: $t('inventory.views.delete'), icon: 'trash-2', danger: true, onSelect: () => remove(v) }]" placement="bottom-end" width="min-w-40">
              <button type="button" class="grid size-7 place-items-center rounded-sm text-muted hover:bg-hover hover:text-ink max-md:size-10" :aria-label="$t('inventory.views.more', { name: v.name })" :title="$t('inventory.views.more', { name: v.name })"><Icon name="ellipsis" :size="15" /></button>
            </Menu>
          </template>
        </InventorySideRow>
      </template>
    </section>
    <SaveViewDialog v-model:open="editing" :customer="customer ?? 'own'" :view="edited" :shares="side.may.edit" @saved="refresh" />
  </div>
</template>
