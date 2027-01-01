<script setup lang="ts">
import { Button, Dialog, Icon, Menu, Sheet, Tabs, Tag, toast, type MenuEntry } from "@flawtrail/ui";

// Everything about one asset: an address, a host, a domain, an application or a network. What is known and who says so is
// at the top, and what was found on it is in the tabs.

const route = useRoute();
const router = useRouter();
const id = route.params.id as string;
const inventory = useInventory();
const { side, chosen: list } = inventory;
const { data, refresh } = mustLoad(await useFetch(`/api/inventory/assets/${id}`, { key: `asset ${id}` }));
if (data.value?.mergedInto) await navigateTo(`/inventory/${data.value.mergedInto}`, { replace: true });
const a = computed(() => data.value!.asset!);
const isIp = computed(() => a.value.type === "ip");
/** An address, a network or a domain is what it is, whatever somebody calls it. The name stands beside it. */
const shownName = computed(() => (["ip", "network", "domain"].includes(a.value.type) ? a.value.key : a.value.name || a.value.key));
const beside = computed(() => (isIp.value ? a.value.hostname.split(".")[0]! : a.value.name !== shownName.value ? a.value.name : ""));
useHead({ title: () => [shownName.value, beside.value].filter(Boolean).join(" ") });
await inventory.stands({ id, customer: a.value.customer?.id ?? "own", key: a.value.key, type: a.value.type, space: a.value.network?.id ?? null, registered: a.value.registered, provider: a.value.provider, region: a.value.region });

// ── The way back to the list, as it was left ──
const backLabel = computed(() => {
  if (a.value.type === "application") return $t("inventory.side.all");
  const place = placeName(list.value, side.value) || side.value.customers.find((c) => c.id === inventory.customer.value)?.name || $t("inventory.side.own");
  return $t(list.value.tab === "domains" || a.value.type === "domain" ? "inventory.asset.backDomains" : "inventory.asset.backHosts", { name: place });
});

// ── Tabs ──
const TABS = {
  ip: ["ports", "names", "tls"], host: ["ports", "names", "tls"], device: ["ports", "names", "tls"],
  domain: ["hosts", "dns", "subdomains", "tls"], application: ["hosts", "tls"], network: [],
} as const;
type AssetTab = "observations" | "dependencies" | "routes" | "ports" | "names" | "tls" | "hosts" | "dns" | "subdomains" | "findings" | "screenshots" | "notes" | "history";
const open = computed(() => a.value.services.filter((s) => s.state === "open"));
const hosts = computed(() => a.value.relations.filter((r) => ["ip", "host", "device"].includes(r.asset.type) && !r.endedAt));
const counts = computed<Partial<Record<AssetTab, number>>>(() => ({
  observations: a.value.counts.observations,
  dependencies: a.value.relations.length < 1000 ? a.value.relations.filter(r => !r.endedAt).length : undefined,
  routes: a.value.services.reduce((n, s) => n + s.endpoints.filter((e) => e.method).length, 0),
  ports: open.value.length, names: a.value.names.length, tls: new Set(a.value.certificates.filter((c) => !c.endedAt).map((c) => c.sha256)).size,
  hosts: hosts.value.length, dns: a.value.dns.filter((d) => !d.endedAt).length, subdomains: a.value.subdomains.length,
  findings: new Set(a.value.findings.map((f) => f.id)).size, screenshots: a.value.counts.images, notes: a.value.notes.length,
}));
const tabs = computed(() => {
  const names: AssetTab[] = TABS[a.value.type].filter((t) => t !== "ports" || !a.value.without.services);
  if (counts.value.routes || (a.value.may.inside && !a.value.without.endpoints && a.value.services.length)) names.splice(names.includes("ports") ? names.indexOf("ports") + 1 : names.length, 0, "routes");
  if (a.value.may.inside && a.value.counts.hasObservations) names.splice(names.includes("ports") ? 1 : names.length, 0, "observations");
  names.push("dependencies", "findings", "screenshots");
  if (a.value.may.inside) names.push("notes", "history");
  return names.map((t) => ({ value: t, label: $t(`inventory.asset.tabs.${t}`), count: counts.value[t] }));
});
const tab = computed<AssetTab>({
  get: () => tabs.value.find((t) => t.value === route.query.tab)?.value ?? tabs.value[0]!.value,
  set: (t) => void router.replace({ query: { ...route.query, tab: t === tabs.value[0]!.value ? undefined : t, port: undefined } }),
});

// ── What is known ──
const facts = computed(() => a.value.facts);
const filled = (f: AssetFact) => (f.who ? f.who.length > 0 : fieldText(f.value) !== "" || (f.key === "asn" && !!f.value));
/** What a person set doesn't get old. */
const oldOf = (f: AssetFact) => (f.old && !f.held ? f.observedAt : null);
const nameOf = (f: AssetFact) => (f.key === "asset_owner" ? $t("inventory.facts.owner") : factName(f.key, f.label));
const who = computed(() => facts.value.filter((f) => filled(f) && (f.who || f.key === "system")));
const rest = computed(() => facts.value.filter((f) => filled(f) && !f.who && !["system", "hostname", "environment", "provider", "region", "asn", "country"].includes(f.key)));
const provider = computed(() => facts.value.find((f) => f.key === "provider"));
const country = computed(() => facts.value.find((f) => f.key === "country"));
const environment = computed(() => facts.value.find((f) => f.key === "environment"));
const asn = computed(() => facts.value.find((f) => f.key === "asn")?.value as { asn: number; name: string } | null | undefined);
const tags = computed(() => [...new Set([...a.value.tags, ...a.value.inheritedTags])]);
const why = computed(() => a.value.exposures.find((e) => e.level === a.value.exposure && e.via === a.value.exposedVia));
/** The other assets of this customer with the same value. */
const same = (f: { key: string; custom?: boolean; filterable?: boolean }) => (v: string) => samePath(inventory.customer.value, a.value.type, f, v);
const netPath = computed(() => a.value.subnet && a.value.network && listPath({ customer: inventory.customer.value ?? undefined, space: a.value.network.id, net: a.value.subnet.net }));
const details = ref(false);
const editing = ref(false);
const noting = ref(false);
async function changed() {
  await Promise.all([refresh(), inventory.refresh()]);
}
const { plugins } = usePlugins();
/** "Look up in Shodan" of the plugins that were given this customer. An administrator also sees the others, and is asked first. */
const allowing = shallowRef<Press | null>(null);
const allowOpen = ref(false);
const lookups = computed(() => {
  const can = (x: PluginAction) => !x.assets || x.assets.includes(a.value.type as "ip");
  const of = (ids: string[], press?: (p: Press) => unknown) => pluginMenu(plugins.value.filter((p) => ids.includes(p.id)), "asset", { assetId: id }, { can, done: changed, press });
  return [...of(a.value.plugins), ...of(a.value.ungiven, (p) => { allowing.value = p; allowOpen.value = true; })];
});
const menu = computed<MenuEntry[]>(() => [
  { label: $t("inventory.asset.details"), icon: "list", onSelect: () => (details.value = true) },
  { label: $t("inventory.asset.copy"), icon: "copy", onSelect: () => void copyText(a.value.key) },
  ...(a.value.may.export ? [
    { separator: true as const },
    { label: $t("inventory.export.view"), icon: "braces", onSelect: () => (asJson.value = true) },
    { label: $t("inventory.export.saveJson"), icon: "file-down", onSelect: () => void save({ ids: [id] }, "json") },
    { label: $t("inventory.export.saveCsv"), icon: "table", onSelect: () => void save({ ids: [id] }, "csv") },
  ] : []),
  ...(lookups.value.length ? [{ separator: true as const }, ...lookups.value] : []),
  ...(a.value.may.review ? [{ separator: true as const }, { label: $t("inventory.merge.with"), icon: "git-merge", onSelect: () => (merging.value = true) }, { label: $t("inventory.merge.separate"), icon: "split", onSelect: () => (separating.value = true) }, { separator: true as const }] : []),
  ...(a.value.may.edit ? [{ label: $t(a.value.state === "active" ? "inventory.form.archive" : "inventory.form.restore"), icon: a.value.state === "active" ? "archive" : "archive-restore", onSelect: () => void setState() }] : []),
  ...(a.value.may.manage ? [{ label: $t("inventory.form.delete"), icon: "trash-2", danger: true, onSelect: () => (deleting.value = true) }] : []),
]);
const asJson = ref(false);
const { save } = useAssetExport();
async function setState() {
  const away = a.value.state === "active";
  await api("/api/inventory/state", { method: "POST", body: { target: { ids: [id] }, state: away ? "archived" : "active" } });
  toast.success($t(away ? "inventory.form.archived" : "inventory.form.restored", { count: 1 }));
  await changed();
}
const merging = ref(false);
const separating = ref(false);
/** The one that stays can be the other one: then that is where they go. */
async function merged(kept: string) {
  await inventory.refresh();
  if (kept !== id) await navigateTo(`/inventory/${kept}`);
  else await refresh();
}
const deleting = ref(false);
const busy = ref(false);
async function remove() {
  busy.value = true;
  try {
    await api(`/api/inventory/assets/${id}`, { method: "DELETE" });
    toast.success($t("inventory.form.deleted", { name: a.value.key }));
    await navigateTo(listPath(list.value));
    void inventory.refresh();
  } finally {
    busy.value = false;
  }
}
function addNote() {
  tab.value = "notes";
  noting.value = true;
}
</script>

<template>
  <PageBody width="xl">
    <BackLink :to="listPath(list)" :label="backLabel" />
    <header class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 class="flex min-w-0 flex-wrap items-baseline gap-x-3 leading-tight text-ink">
            <span :class="['min-w-0 [overflow-wrap:anywhere]', a.type === 'application' || a.type === 'device' ? 'font-display text-[1.5rem] font-extrabold tracking-[-0.035em]' : 'font-mono text-[1.375rem] font-semibold tracking-[-0.02em] sm:text-[1.625rem]']">{{ shownName }}</span>
            <span v-if="beside" class="text-[1.125rem] font-medium text-ink-2" :title="a.hostname">{{ beside }}</span>
          </h1>
          <NuxtLink v-if="environment && fieldText(environment.value)" :to="same(environment)(fieldText(environment.value))!" class="inline-flex min-h-6 items-center hover:underline" :title="$t('inventory.asset.same', { what: $t('inventory.facts.environment') })"><Tag class="px-2 py-0.5 !text-xs">{{ fieldText(environment.value) }}</Tag></NuxtLink>
          <NuxtLink v-for="t in tags.filter((x) => x !== fieldText(environment?.value))" :key="t" :to="same({ key: 'tags' })(t)!" class="inline-flex min-h-6 items-center hover:underline" :title="a.tags.includes(t) ? $t('inventory.asset.same', { what: $t('inventory.filter.names.tag') }) : $t('inventory.asset.inherited')"><Tag class="px-2 py-0.5 !text-xs">{{ t }}</Tag></NuxtLink>
          <span v-if="a.state !== 'active'" class="rounded-xs bg-sunken px-2 py-0.5 text-xs font-medium text-warning">{{ $t(`inventory.filter.states.${a.state as "retired"}`) }}</span>
        </div>
        <p class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <ExposureLabel :exposure="a.exposure" alone />
          <template v-if="a.exposedVia"><span class="text-muted">{{ $t(why?.how === "gateway" ? "inventory.asset.via" : "inventory.asset.viaProxy") }}</span><span class="font-mono text-[0.78125rem] text-ink-2 [overflow-wrap:anywhere]">{{ a.exposedVia }}</span></template>
          <span v-if="a.stale" class="ml-2 inline-flex items-center gap-1.5 text-warning"><Icon name="clock" :size="14" />{{ $t("inventory.asset.stale") }}</span>
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button v-if="tab !== 'dependencies'" icon="waypoints" @click="navigateTo({ path: '/inventory/graph', query: { customer: inventory.customer.value, asset: a.id } })">{{ $t("inventory.graph.graph") }}</Button>
        <Button v-if="a.may.edit" size="sm" icon="plus" @click="addNote">{{ $t("inventory.asset.addNote") }}</Button>
        <Button v-if="a.may.edit" size="sm" icon="pencil-line" @click="editing = true">{{ $t("inventory.asset.edit") }}</Button>
        <Menu :items="menu" placement="bottom-end"><Button size="sm" variant="ghost" square icon="ellipsis" :aria-label="$t('inventory.asset.more')" /></Menu>
      </div>
    </header>

    <NuxtLink v-if="a.counts.review" :to="`/inventory/review?customer=${inventory.customer.value}&asset=${a.id}`" class="mt-4 inline-flex items-center gap-2 rounded-md bg-accent-soft px-3 py-1.5 text-sm font-medium text-accent-text hover:underline"><Icon name="git-compare" :size="15" />{{ $t("inventory.asset.toReview", { count: a.counts.review }) }}</NuxtLink>

    <div class="mt-5 grid gap-x-8 gap-y-2.5 border-t border-line pt-4 pb-6 text-sm @[34rem]/page:grid-cols-2 @[50rem]/page:grid-cols-[1.35fr_1fr_0.9fr]">
      <dl class="flex min-w-0 flex-col gap-1.5">
        <InventoryFact v-for="f in who.slice(0, 4)" :key="f.key" :label="nameOf(f)" :old="oldOf(f)">
          <template #source><FactSources :fact="f" :name="nameOf(f)" :asset="a" @changed="changed" /></template>
          <span v-if="f.who" class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"><template v-for="w in f.who" :key="w.id || w.name"><PersonCard v-if="w.id" :person="w" :size="18" /><span v-else>{{ w.name }}</span></template></span>
          <NuxtLink v-else-if="a.system" :to="`/systems/${a.system.id}`" class="font-medium text-ink hover:underline">{{ a.system.name }}</NuxtLink>
        </InventoryFact>
        <InventoryFact v-if="!who.length" :label="$t('inventory.facts.owner')"><span class="text-muted">{{ $t("inventory.list.unassigned") }}</span></InventoryFact>
      </dl>
      <dl class="flex min-w-0 flex-col gap-1.5 @[34rem]/page:[--fact-label:5.25rem]">
        <InventoryFact v-if="a.subnet && netPath" :label="$t('inventory.asset.subnet')"><NuxtLink :to="netPath" class="font-mono text-[0.78125rem] text-ink underline decoration-line-strong underline-offset-3 hover:decoration-current" :title="$t('inventory.asset.same', { what: $t('inventory.asset.subnet') })">{{ a.subnet.net }}</NuxtLink><span v-if="a.subnet.name" class="ml-2 text-muted">{{ a.subnet.name }}</span></InventoryFact>
        <InventoryFact v-if="a.type === 'domain' && a.registered !== a.key" :label="$t('inventory.asset.under')"><NuxtLink :to="listPath({ customer: inventory.customer.value ?? undefined, registered: a.registered, tab: 'domains' })" class="text-ink underline decoration-line-strong underline-offset-3 hover:decoration-current">{{ a.registered }}</NuxtLink></InventoryFact>
        <InventoryFact v-if="provider && filled(provider)" :label="$t('inventory.facts.provider')" :old="oldOf(provider)"><template #source><FactSources :fact="provider" :name="$t('inventory.facts.provider')" :asset="a" @changed="changed" /></template><SameValue :to="same(provider)(a.provider)" :what="$t('inventory.facts.provider')">{{ fieldText(provider.value) }}</SameValue><template v-if="a.region">, <SameValue :to="same({ key: 'region' })(a.region)" :what="$t('inventory.facts.region')">{{ a.region }}</SameValue></template></InventoryFact>
        <InventoryFact v-if="asn" :label="$t('inventory.facts.asn')"><SameValue :to="same({ key: 'asn' })(String(asn.asn))" :what="$t('inventory.facts.asn')">{{ `AS${asn.asn}` }}</SameValue><span v-if="asn.name" class="ml-2 text-muted">{{ asn.name }}</span></InventoryFact>
        <InventoryFact v-if="country && filled(country)" :label="$t('inventory.facts.country')" :old="oldOf(country)"><template #source><FactSources :fact="country" :name="$t('inventory.facts.country')" :asset="a" @changed="changed" /></template><InventoryValue :fact="country" :name="$t('inventory.facts.country')" :to="same(country)" /></InventoryFact>
        <InventoryFact v-if="a.network && a.network.kind !== 'public'" :label="$t('inventory.asset.network')">{{ a.network.name }}</InventoryFact>
      </dl>
      <div class="flex min-w-0 flex-col gap-1.5 @[50rem]/page:[--fact-label:5.25rem]">
        <dl class="contents">
          <InventoryFact :label="$t('inventory.asset.firstSeen')"><time :datetime="a.firstSeenAt ?? undefined" :title="fullDate(a.firstSeenAt)">{{ a.firstSeenAt ? formatDate(a.firstSeenAt, { day: "numeric", month: "short", year: "numeric" }) : $t("inventory.list.never") }}</time></InventoryFact>
          <InventoryFact :label="$t('inventory.asset.lastSeen')"><time :datetime="a.lastSeenAt ?? undefined" :title="fullDate(a.lastSeenAt)">{{ timeAgo(a.lastSeenAt) || $t("inventory.list.never") }}</time></InventoryFact>
          <InventoryFact v-for="f in rest.slice(0, 3)" :key="f.key" :label="nameOf(f)" :old="oldOf(f)"><template #source><FactSources :fact="f" :name="nameOf(f)" :asset="a" @changed="changed" /></template><InventoryValue :fact="f" :name="nameOf(f)" :to="same(f)" /></InventoryFact>
        </dl>
        <button v-if="who.length > 4 || rest.length > 3" type="button" class="self-start text-sm text-muted hover:text-ink hover:underline" @click="details = true">{{ $t("inventory.asset.details") }}</button>
      </div>
    </div>

    <Tabs v-model="tab" :tabs="tabs" :aria-label="$t('inventory.asset.tabs.label')" class="mb-5" list-class="px-0!" />
    <button v-if="tab === 'ports' && a.counts.observations" type="button" class="mb-4 flex w-full flex-wrap items-center gap-2 rounded-lg border border-line bg-panel px-4 py-3 text-left text-sm font-medium hover:bg-hover" @click="tab = 'observations'">
      <span class="size-2 rounded-full bg-warning" />
      {{ a.counts.observations === 1 ? $t("inventory.observations.one") : $t("inventory.observations.summary", { count: a.counts.observations }) }}
      <span class="ml-auto text-accent-text">{{ $t("inventory.observations.show") }} →</span>
    </button>
    <AssetPorts v-if="tab === 'ports'" :asset="a" />
    <AssetObservations v-else-if="tab === 'observations'" :asset="a" @changed="changed" />
    <AssetDependencies v-else-if="tab === 'dependencies'" :asset="a" :name="shownName" @changed="changed" />
    <AssetRoutes v-else-if="tab === 'routes'" :asset="a" />
    <AssetNames v-else-if="tab === 'names'" :asset="a" />
    <AssetHosts v-else-if="tab === 'hosts'" :hosts="hosts" />
    <AssetDns v-else-if="tab === 'dns'" :asset="a" />
    <AssetSubdomains v-else-if="tab === 'subdomains'" :asset="a" />
    <AssetCertificates v-else-if="tab === 'tls'" :asset="a" />
    <AssetFindings v-else-if="tab === 'findings'" :asset="a" @changed="changed" />
    <AssetImages v-else-if="tab === 'screenshots'" :asset="a" @changed="changed" />
    <AssetNotes v-else-if="tab === 'notes'" v-model:writing="noting" :asset="a" @changed="refresh" />
    <AssetHistory v-else :asset="a" @changed="changed" />

    <AssetSheet v-if="a.may.edit" v-model:open="editing" :asset="a" :customer="inventory.customer.value" @saved="changed" />
    <PluginAllow v-if="a.ungiven.length" v-model:open="allowOpen" :press="allowing" :customer="a.customer" />
    <Dialog v-model:open="deleting" :title="$t('inventory.form.deleteTitle', { name: a.key })" :description="$t('inventory.form.deleteHelp')" size="sm">
      <template #footer>
        <Button variant="ghost" @click="deleting = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="danger" :loading="busy" @click="remove">{{ $t("inventory.form.delete") }}</Button>
      </template>
    </Dialog>
    <Sheet v-model:open="details" :title="$t('inventory.asset.details')" width-class="w-[min(94vw,460px)]"><AssetDetails :asset="a" @changed="changed" /></Sheet>
    <!-- The entry of the menu that opened it is gone when it closes. -->
    <AssetJson v-if="a.may.export" v-model:open="asJson" :asset="a" />
    <template v-if="a.may.review">
      <AssetMerge v-model:open="merging" :asset="a" :customer="inventory.customer.value ?? 'own'" @merged="merged" />
      <AssetSeparate v-model:open="separating" :asset="a" :customer="inventory.customer.value ?? 'own'" @done="changed" />
    </template>
  </PageBody>
</template>
