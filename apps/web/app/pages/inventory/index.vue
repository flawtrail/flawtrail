<script setup lang="ts">
import type { InventorySearch } from "@flawtrail/core";
import { onKeyStroke } from "@vueuse/core";
import { Button, Dialog, EmptyState, LoadingText, Menu, Select, Tabs, Tag, toast, type MenuEntry } from "@flawtrail/ui";

// A part of the inventory: a network, what a provider hosts, a domain, or all of it. What is chosen is in the page's
// address, so that it can be sent to somebody, and so that Back works.

const route = useRoute();
const router = useRouter();
const inventory = useInventory();
const { side, customer, views } = inventory;
const may = computed(() => side.value.may);

// On the way to another page the address isn't this page's any more. The list stays as it was until it is gone.
const q = shallowRef(listQuery(route.query));
watch(() => route.query, (now) => {
  const next = listQuery(now);
  if (route.path === "/inventory" && !sameList(next, q.value)) q.value = next;
});
await inventory.opens(q.value);
const at = computed(() => Object.fromEntries(PLACE.flatMap((k) => (q.value[k] ? [[k, q.value[k]]] : []))));
const { data: about, error, refresh: again } = canFail(await useFetch("/api/inventory/place", { query: computed(() => ({ customer: customer.value ?? "own", ...at.value })), immediate: !!customer.value }));

// ── Tabs ──
const tabs = computed(() => {
  const a = about.value;
  const inNetwork = !q.value.provider && !q.value.registered;
  return ([
    ["hosts", !a?.without.hosts],
    ["domains", !!a?.domains || q.value.registered],
    ["applications", !!a?.applications],
    ["subnets", inNetwork && !a?.without.networks && !!side.value.overview?.spaces.length],
    ["changes", may.value.inside],
    ["tags", true],
  ] as [ListTab, boolean][]).filter(([, there]) => there).map(([t]) => ({ value: t, label: $t(`inventory.list.tabs.${t}`) }));
});
const usual = computed<ListTab>(() => (about.value && !about.value.hosts && about.value.domains ? "domains" : (tabs.value[0]?.value ?? "hosts")));
const tab = computed<ListTab>({
  get: () => tabs.value.find((t) => t.value === q.value.tab)?.value ?? usual.value,
  // The filters of one tab mean something else in another. The place stays.
  set: (t) => void router.push(listPath({ customer: q.value.customer, ...at.value, ...(t !== usual.value && { tab: t }) })),
});
const listed = computed(() => (tab.value === "hosts" || tab.value === "domains" || tab.value === "applications" ? tab.value : null));
/** The page has it at once, and its address a moment later: whoever presses two filters quickly gets both. */
function change(over: ListQuery) {
  q.value = Object.fromEntries(Object.entries({ ...without(q.value, "page", ...("page" in over ? [] : ["view" as const])), ...over }).filter(([, v]) => v));
  return router.replace({ path: "/inventory", query: asQuery(q.value) });
}

// ── The list ──
const PER = ["25", "50", "100", "200"];
const per = useCookie<string>("sk-inventory-per", { default: () => "50", sameSite: "lax", maxAge: 400 * 24 * 3600 });
const filters = computed(() => ({ customer: customer.value ?? "own", kind: listed.value ? KIND_OF[listed.value] : undefined, ...at.value, ...Object.fromEntries(FILTERS.flatMap((k) => (q.value[k] ? [[k, q.value[k]]] : []))) }));
const DOWN = new Set(["seen", "first", "ports", "screenshot"]);
const sort = computed(() => q.value.sort ?? "seen");
const dir = computed(() => (q.value.dir as "asc" | "desc" | undefined) ?? (DOWN.has(sort.value) ? "desc" : "asc"));
const ask = computed(() => ({ ...filters.value, sort: sort.value, dir: dir.value, page: q.value.page ?? "1", per: PER.includes(per.value) ? per.value : "50" }));
const list = canFail(await useFetch("/api/inventory/assets", { query: ask, immediate: !!customer.value && !!listed.value, watch: false }));
watch(ask, () => listed.value && list.refresh());
const kinds = computed(() => listFilters(listed.value ?? "hosts", { fields: about.value?.fields ?? [], owner: !about.value?.without.owner, environment: !about.value?.without.environment, inside: may.value.inside }));
const items = computed(() => list.data.value?.items ?? []);
const total = computed(() => list.data.value?.total ?? 0);
const page = computed(() => Number(q.value.page ?? 1));
const pages = computed(() => Math.max(1, Math.ceil(total.value / Number(ask.value.per))));
// Something was deleted, or the address is an old one.
watch([page, pages, list.pending], () => !list.pending.value && total.value && page.value > pages.value && void change({ page: String(pages.value) }));
const setSort = (key: string) => change(sort.value === key ? { sort: key, dir: dir.value === "asc" ? "desc" : "asc" } : { sort: key, dir: undefined });

// ── Columns ──
const all = computed(() => {
  const name: { value: string; label: string; sort?: string }[] = [
    ...(listed.value === "domains" ? [{ value: "leadsTo", label: $t("inventory.list.leadsTo") }] : []),
    ...(listed.value === "hosts" ? [{ value: "hostname", label: $t("inventory.facts.hostname"), sort: "hostname" }] : []),
    { value: "exposure", label: $t("inventory.list.exposure"), sort: "exposure" },
    { value: "environment", label: $t("inventory.facts.environment"), sort: "environment" },
    { value: "system", label: $t("inventory.facts.system"), sort: "system" },
    { value: "provider", label: $t("inventory.facts.provider"), sort: "provider" },
    { value: "region", label: $t("inventory.facts.region"), sort: "region" },
    { value: "asn", label: $t("inventory.facts.asn"), sort: "asn" },
    { value: "country", label: $t("inventory.facts.country"), sort: "country" },
    ...(listed.value === "hosts" ? [{ value: "os", label: $t("inventory.facts.os"), sort: "os" }, { value: "ports", label: $t("inventory.list.ports"), sort: "ports" }] : []),
    { value: "screenshot", label: $t("inventory.list.screenshot"), sort: "screenshot" },
    ...(about.value?.fields ?? []).map((f) => ({ value: `field:${f.key}`, label: f.label })),
    { value: "owner", label: $t("inventory.facts.owner"), sort: "owner" },
    { value: "tags", label: $t("inventory.facts.tags") },
    { value: "firstSeen", label: $t("inventory.asset.firstSeen"), sort: "first" },
    { value: "lastSeen", label: $t("inventory.list.lastSeen"), sort: "seen" },
  ];
  return name.filter((c) => !(c.value === "owner" && about.value?.without.owner) && !(c.value === "environment" && about.value?.without.environment));
});
/** What somebody chose for themselves counts before what the settings say. */
const own = useCookie<Record<string, string[]>>("sk-inventory-columns", { default: () => ({}), sameSite: "lax", maxAge: 400 * 24 * 3600 });
const shownColumns = computed<string[]>({
  get: () => own.value[listed.value ?? "hosts"] ?? [...(listed.value === "domains" ? ["leadsTo"] : []), ...(about.value?.columns[listed.value ?? "hosts"] ?? [])],
  set: (v) => (own.value = { ...own.value, [listed.value ?? "hosts"]: v }),
});
const columns = computed(() => all.value.filter((c) => shownColumns.value.includes(c.value)));

// ── What is selected ──
const selects = computed(() => may.value.edit || may.value.export);
const back = useLastList();
const cameBack = back.value && sameList(back.value.query, q.value) ? back.value : null;
const chosen = ref<string[]>(cameBack?.chosen ?? []);
const whole = ref(false);
// Another list has other things in it.
watch(filters, () => ((chosen.value = []), (whole.value = false)));
watch(chosen, () => (whole.value = false));
const count = computed(() => (whole.value ? total.value : chosen.value.length));
const target = computed(() => (whole.value ? { customer: customer.value ?? "own", filters: filters.value } : { ids: chosen.value }));

// ── Coming back to where they were ──
const body = useTemplateRef<{ $el: HTMLElement }>("body");
const remember = () => (back.value = { customer: customer.value, query: q.value, scroll: body.value?.$el.scrollTop ?? 0, chosen: chosen.value });
onBeforeRouteLeave(() => void remember());
onMounted(async () => {
  if (!cameBack) return;
  const put = () => body.value && (body.value.$el.scrollTop = cameBack.scroll);
  await nextTick();
  put();
});

// ── What the page is called ──
const name = computed(() => placeName(q.value, side.value));
const view = computed(() => views.value.find((v) => v.id === q.value.view));
const title = computed(() => (view.value ? viewName(view.value) : name.value || side.value.customers.find((c) => c.id === customer.value)?.name || $t("inventory.side.own")));
const isNet = computed(() => !view.value && !!q.value.net);
const line = computed(() => {
  const a = about.value;
  if (!a) return "";
  if (view.value) return $t("inventory.list.assets", { count: total.value });
  if (q.value.net) return $t("inventory.list.known", { count: a.ips, room: roomText(a.room ?? "0") });
  if (q.value.registered) return $t("inventory.list.under", { count: a.domains });
  if (q.value.provider) return $t("inventory.list.public", { count: a.ips });
  return $t("inventory.list.all", { hosts: $t("inventory.list.hosts", { count: a.hosts }), domains: $t("inventory.list.domains", { count: a.domains }), networks: $t("inventory.list.networks", { count: a.networks }) });
});
useHead({ title: () => `${title.value}, ${$t("inventory.title")}` });

const filterBar = useTemplateRef<{ focus: () => void }>("filterBar");
onKeyStroke("/", (e) => {
  if (keyTaken(e) || !filterBar.value) return;
  e.preventDefault();
  filterBar.value.focus();
});

const adding = ref(false);
const saving = ref(false);
const tagging = ref(false);
const addMenu = computed<MenuEntry[]>(() => [
  { label: $t("inventory.list.addAsset"), icon: "plus", onSelect: () => (adding.value = true) },
  { label: $t("inventory.list.import"), icon: "file-input", onSelect: () => navigateTo(`/inventory/import?customer=${customer.value}`) },
]);
// ── Finding them another way ──
const { me, can } = useMe();
/** Whether the assistant is there for this person. */
const asks = computed(() => !!me.value?.ai?.enabled && can("ai.use"));
const affected = ref(false);
/** What the assistant wrote stands in the filters, like what somebody writes. It is a new search, in the same place. */
function searchFor({ list, search }: InventorySearch) {
  const to = tabs.value.some((t) => t.value === list) ? list : (listed.value ?? "hosts");
  const there = listFilters(to, { fields: about.value?.fields ?? [], owner: !about.value?.without.owner, environment: !about.value?.without.environment, inside: may.value.inside });
  void change({ ...Object.fromEntries(FILTERS.map((k) => [k, undefined])), tab: to === usual.value ? undefined : to, sort: undefined, dir: undefined, ...filtersIn({}, search, there) });
}

// ── Views ──
const viewQuery = computed(() => ({ ...at.value, ...Object.fromEntries(FILTERS.flatMap((k) => (q.value[k] ? [[k, q.value[k]]] : []))), kind: listed.value ? KIND_OF[listed.value] : undefined, sort: q.value.sort, dir: q.value.dir }));
async function savedView(id: string) {
  await inventory.refresh();
  const v = views.value.find((x) => x.id === id);
  if (v) await navigateTo(viewPath(v, customer.value));
}
const { mayChange, remove: removeView } = useSavedViews();
const editing = ref(false);
/** What it would be called by its filters: Servers in France and Canada. */
const suggested = computed(() => viewNameFor(q.value, { tab: tab.value, place: name.value, filters: kinds.value, called: list.data.value?.called ?? {} }));

// ── Changing them ──
const putting = ref(false);
/** All that a list shows can be a great many, so that is asked about first. */
const asking = ref(false);
/** Puts them away, or takes them back when the list shows those that were put away. */
const putAway = computed(() => q.value.state !== "archived" && q.value.state !== "retired");
async function setState() {
  putting.value = true;
  try {
    const { changes, job } = await api<{ changes: number; job: string | null }>("/api/inventory/state", { method: "POST", body: { target: target.value, state: putAway.value ? "archived" : "active" } });
    asking.value = false;
    // With a job, the page says itself how far it is.
    if (!job) toast.success($t(putAway.value ? "inventory.form.archived" : "inventory.form.restored", { count: changes }));
    await done();
  } catch {
    // Said already.
  } finally {
    putting.value = false;
  }
}
async function added(asset: { id: string }) {
  await done();
  await navigateTo(`/inventory/${asset.id}`);
}
async function done() {
  chosen.value = [];
  await Promise.all([list.refresh(), again(), inventory.refresh()]);
}
/** The tags to choose from: what the settings suggest, then what is used here most. */
const used = shallowRef<string[]>([]);
watch(tagging, async (on) => {
  if (on) used.value = await api<{ items: { label: string }[] }>("/api/inventory/facets", { query: { customer: customer.value ?? "own", ...at.value, of: "tag", most: 16 }, quiet: true }).then((p) => p.items.map((t) => t.label), () => []);
});
const offered = computed(() => {
  const names = [...(about.value?.suggested ?? []), ...used.value];
  return names.filter((t, i) => names.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i).slice(0, 16);
});
const nothingAtAll = computed(() => !!about.value && !about.value.hosts && !about.value.domains && !about.value.applications && !about.value.networks && !PLACE.some((k) => q.value[k]));
const filtered = computed(() => FILTERS.some((k) => q.value[k]));
</script>

<template>
  <PageBody ref="body" width="xl">
    <EmptyState v-if="!customer" icon="network" :title="$t('inventory.list.nothingSee')" />
    <LoadFailed v-else-if="error && !about" :title="$t('inventory.list.failed')" :again="again" />
    <template v-else>
      <header class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 pb-4">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 :class="['min-w-0 leading-tight text-ink [overflow-wrap:anywhere]', isNet ? 'font-mono text-[1.375rem] font-semibold tracking-[-0.02em] sm:text-[1.625rem]' : 'font-display text-[1.5rem] font-extrabold tracking-[-0.035em] sm:text-[1.75rem]']">{{ title }}</h1>
            <Tag v-if="about?.space && isNet" class="px-2 py-0.5 !text-xs">{{ about.space.kind === "public" ? $t("inventory.list.ownRange") : about.named?.name || about.space.name || $t("inventory.list.internalNetwork") }}</Tag>
            <Tag v-for="t in about?.named?.tags ?? []" :key="t" class="px-2 py-0.5 !text-xs">{{ t }}</Tag>
            <template v-if="view && mayChange(view)">
              <Button size="xs" variant="ghost" icon="pencil-line" @click="editing = true">{{ $t("app.common.edit") }}</Button>
              <Button size="xs" variant="ghost" icon="trash-2" @click="removeView(view)">{{ $t("inventory.views.delete") }}</Button>
            </template>
          </div>
          <p class="mt-1 text-sm text-muted tabular-nums">{{ line }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2 max-sm:[&_svg]:hidden">
          <Button v-if="items.length" icon="waypoints" @click="remember(); navigateTo({ path: '/inventory/graph', query: { customer, asset: chosen[0] || items[0]?.id } })">{{ $t("inventory.graph.graph") }}</Button>
          <Button v-if="may.review" size="sm" icon="git-compare" @click="navigateTo(`/inventory/review?customer=${customer}`)">{{ $t("inventory.list.review") }}<span v-if="side.review" class="ml-0.5 rounded-full bg-accent-soft px-1.5 text-2xs font-semibold text-accent-text tabular-nums">{{ formatNumber(side.review) }}</span></Button>
          <Button v-if="may.inside" size="sm" icon="plug" @click="navigateTo(`/inventory/sources?customer=${customer}`)">{{ $t("inventory.list.sources") }}</Button>
          <Button v-if="listed && !nothingAtAll" size="sm" icon="bookmark" class="max-sm:size-8 max-sm:px-0 max-sm:[&_svg]:!block" :title="$t('inventory.views.save')" @click="saving = true"><span class="max-sm:sr-only">{{ $t("inventory.views.save") }}</span></Button>
          <Button v-if="may.manage" size="sm" square icon="settings" class="!size-8 max-sm:[&_svg]:!block" :aria-label="$t('inventory.settings.open')" :title="$t('inventory.settings.open')" @click="navigateTo(customer && customer !== 'own' ? `/settings/inventory?customer=${customer}` : '/settings/inventory')" />
          <Menu v-if="may.add" :items="addMenu" placement="bottom-end"><Button size="sm" variant="primary" icon="plus">{{ $t("inventory.list.add") }}</Button></Menu>
        </div>
      </header>

      <InventoryBulk :jobs="about?.working ?? []" @ended="done" />
      <EmptyState v-if="nothingAtAll" icon="network" :title="$t('inventory.list.nothing')" :description="$t(may.add ? 'inventory.list.nothingHelp' : 'inventory.list.nothingYet')">
        <template v-if="may.add">
          <Button variant="primary" icon="file-input" @click="navigateTo(`/inventory/import?customer=${customer}`)">{{ $t("inventory.list.import") }}</Button>
          <Button icon="plus" @click="adding = true">{{ $t("inventory.list.addAsset") }}</Button>
        </template>
      </EmptyState>
      <template v-else>
        <Tabs v-model="tab" :tabs="tabs" :aria-label="$t('inventory.list.tabs.label')" class="mb-4" list-class="px-0!" />

        <template v-if="listed">
          <InventoryFilters ref="filterBar" v-model:shown="shownColumns" :tab="listed" :query="q" :filters="kinds" :within="filters" :called="list.data.value?.called ?? {}" :columns="all" @change="change">
            <template v-if="asks" #ask><AskSearch @found="searchFor" /></template>
            <Button v-if="listed === 'hosts'" size="xs" variant="ghost" icon="shield-alert" class="max-sm:min-h-9" @click="affected = true">{{ $t("inventory.ask.open") }}</Button>
            <ExportMenu v-if="may.export && total" quiet :target="{ customer: customer ?? 'own', filters }" :tab="listed" />
          </InventoryFilters>
          <LoadFailed v-if="list.error.value" :title="$t('inventory.list.failed')" :again="list.refresh" />
          <LoadingText v-else-if="list.pending.value && !list.data.value">{{ $t("app.filter.loading") }}</LoadingText>
          <InventoryNoMatch v-else-if="!items.length && filtered" :query="q" :filters="kinds" :within="filters" @change="change" />
          <EmptyState v-else-if="!items.length" icon="search" :title="$t('inventory.list.nothing')" :description="$t(may.add ? 'inventory.list.nothingHelp' : 'inventory.list.nothingYet')" />
          <template v-else>
            <div v-if="chosen.length && selects" class="sticky top-2 z-[2] mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-line-strong bg-raised px-3 py-2 text-sm shadow-float" role="status">
              <span class="font-medium text-ink tabular-nums">{{ whole ? $t("inventory.list.allChosen", { count: formatNumber(total) }) : $t("inventory.list.chosen", { count: chosen.length }) }}</span>
              <button v-if="!whole && chosen.length < total && chosen.length >= items.length" type="button" class="text-accent-text hover:underline" @click="whole = true">{{ $t("inventory.list.chooseAll", { count: formatNumber(total) }) }}</button>
              <div class="ml-auto flex items-center gap-2 max-sm:-ml-0.5">
                <ExportMenu v-if="may.export" :target="target" :tab="listed" />
                <Button v-if="may.edit" size="xs" icon="tags" @click="tagging = true">{{ $t("inventory.list.tabs.tags") }}</Button>
                <Button v-if="may.edit" size="xs" :icon="putAway ? 'archive' : 'archive-restore'" :loading="putting && !asking" @click="whole ? (asking = true) : setState()">{{ $t(putAway ? "inventory.form.archive" : "inventory.form.restore") }}</Button>
                <Button size="xs" variant="ghost" @click="chosen = []">{{ $t("inventory.list.unselect") }}</Button>
              </div>
            </div>
            <InventoryRows v-model:chosen="chosen" :tab="listed" :items="items" :columns="columns" :sort="sort" :dir="dir" :selects="selects" :class="list.pending.value && 'opacity-60 transition-opacity'" @sort="setSort" @open="remember" />
            <footer class="flex flex-wrap items-center justify-between gap-3 pt-3 text-sm text-muted">
              <p class="tabular-nums">{{ $t("inventory.list.range", { from: formatNumber((page - 1) * Number(ask.per) + 1), to: formatNumber(Math.min(total, page * Number(ask.per))), total: $t(`inventory.list.${listed}`, { count: total }) }) }}</p>
              <div class="flex items-center gap-2">
                <Select v-model="per" variant="quiet" :aria-label="$t('inventory.list.perPage', { count: per })" :options="PER.map((n) => ({ value: n, label: $t('inventory.list.perPage', { count: n }) }))" @update:model-value="change({ page: undefined })" />
                <Button size="sm" variant="ghost" square icon="chevron-left" :aria-label="$t('inventory.list.previous')" :disabled="page <= 1" @click="change({ page: page > 2 ? String(page - 1) : undefined })" />
                <Button size="sm" variant="ghost" square icon="chevron-right" :aria-label="$t('inventory.list.next')" :disabled="page >= pages" @click="change({ page: String(page + 1) })" />
              </div>
            </footer>
          </template>
        </template>
        <InventorySubnets v-else-if="tab === 'subnets'" :query="q" />
        <InventoryTags v-else-if="tab === 'tags'" :query="q" :within="{ customer: customer ?? 'own', ...at }" :tab="usual" />
        <InventoryChangesOf v-else :key="listPath(q)" :query="{ customer: customer ?? 'own', ...at }" />
      </template>
      <AssetSheet v-model:open="adding" :customer="customer" :kind="listed === 'domains' ? 'domain' : listed === 'applications' ? 'application' : 'ip'" :network="about?.space?.kind === 'public' ? undefined : about?.space?.name" @saved="added" />
      <TagDialog v-model:open="tagging" :target="target" :count="count" :offered="offered" @saved="done" />
      <Dialog v-model:open="asking" :title="$t(putAway ? 'inventory.bulk.archiveAll' : 'inventory.bulk.restoreAll', { count })" size="sm">
        <p class="text-sm text-ink-2">{{ $t(putAway ? "inventory.bulk.archiveHelp" : "inventory.bulk.restoreHelp") }}</p>
        <template #footer>
          <Button variant="ghost" @click="asking = false">{{ $t("app.common.cancel") }}</Button>
          <Button variant="primary" :loading="putting" @click="setState">{{ $t(putAway ? "inventory.form.archive" : "inventory.form.restore") }}</Button>
        </template>
      </Dialog>
      <LazyFindAffected v-if="affected" v-model:open="affected" :customer="customer" :ai="asks" :shares="may.edit" @saved="inventory.refresh()" />
      <SaveViewDialog v-model:open="saving" :customer="customer" :query="viewQuery" :suggested="suggested" :shares="may.edit" @saved="savedView" />
      <SaveViewDialog v-if="view" v-model:open="editing" :customer="customer" :view="view" :shares="may.edit" @saved="inventory.refresh()" />
    </template>
  </PageBody>
</template>
