<script setup lang="ts">
import { Button, DatePicker, Dialog, LoadingText, Select } from "@flawtrail/ui";
import type { AssetGraphData, GraphNode } from "../../../server/utils/inventory/graph";

const route = useRoute();
const { side, chosen, customer } = useInventory();
const asset = computed(() => typeof route.query.asset === "string" ? route.query.asset : "");
const model = shallowRef<AssetGraphData>();
const scope = computed(() => model.value?.customer ?? customer.value ?? "own");
const whose = computed(() => side.value.customers.find(c => c.id === scope.value)?.name || $t("inventory.side.own"));
const picking = ref(false);
const filtering = ref(false);
const full = ref(false);
const busy = ref(false);
const failed = ref("");
const hops = ref("2");
const steps = computed(() => [{ value: "1", label: $t("inventory.graph.one") }, { value: "2", label: $t("inventory.graph.two") }]);
const page = ref(1);
const today = new Date().toISOString().slice(0, 10);
const at = ref("");
const view = ref<AssetGraphData["view"]>("all");
const branch = ref("");
const deep = computed(() => view.value === "routes" || view.value === "shared");
const draft = ref<AssetGraphData["view"]>("all");
const day = ref("");
const options = computed(() => (["all", "links", "services", "certificates", "findings"] as const)
  .filter(v => !day.value || v !== "findings").map(value => ({ value, label: $t(`inventory.graph.views.${value}`) })));
function filter() {
  draft.value = deep.value ? "all" : view.value;
  day.value = at.value;
  filtering.value = true;
}
function apply(v: AssetGraphData["view"], date = "", id = "") {
  view.value = v;
  at.value = date || "";
  branch.value = id;
  page.value = 1;
  filtering.value = false;
}
function focus(id: string) {
  picking.value = false;
  apply("all", at.value);
  if (asset.value !== id) void navigateTo({ path: "/inventory/graph", query: { customer: scope.value, asset: id } });
}
function explore(n: GraphNode) {
  if (n.assetId) focus(n.assetId);
  else if (n.certificateId) apply("shared", at.value, n.certificateId);
  else if (n.serviceId) apply("routes", "", n.serviceId);
}
const query = computed(() => ({
  hops: deep.value ? "2" : hops.value, view: view.value, page: page.value,
  at: at.value || undefined, serviceId: view.value === "routes" ? branch.value : undefined,
  certificateId: view.value === "shared" ? branch.value : undefined,
}));
let pending: AbortController | undefined;
async function load() {
  pending?.abort();
  failed.value = "";
  if (!asset.value) {
    busy.value = false;
    model.value = undefined;
    return;
  }
  busy.value = true;
  const controller = new AbortController();
  pending = controller;
  try {
    const result = await api<AssetGraphData>("/api/inventory/assets/" + encodeURIComponent(asset.value) + "/graph", {
      signal: controller.signal, quiet: true, query: query.value,
    });
    if (!controller.signal.aborted) model.value = result;
  } catch (error) {
    if (!controller.signal.aborted) {
      failed.value = errorMessage(error);
      model.value = undefined;
    }
  } finally {
    if (!controller.signal.aborted) busy.value = false;
  }
}
watch(asset, () => {
  model.value = undefined;
  apply("all", at.value);
}, { flush: "sync" });
watch([asset, query], load);
onMounted(load);
onBeforeUnmount(() => pending?.abort());
useHead({ title: () => $t("inventory.graph.title") });
</script>

<template>
  <section :class="['flex min-w-0 flex-col bg-bg text-ink', full ? 'fixed inset-0 z-40 p-1' : 'h-full gap-3 p-2 sm:gap-5 sm:p-5']" @keydown.esc="!filtering && !picking && (full = false)">
    <header v-if="!full" class="flex items-center justify-between gap-2 px-1 pt-1">
      <div class="min-w-0">
        <h1 class="font-display text-xl font-extrabold tracking-tight sm:text-[1.65rem]">{{ $t("inventory.graph.title") }}</h1>
        <p class="mt-0.5 truncate text-sm text-muted">{{ whose }}</p>
      </div>
      <div class="flex gap-1.5">
        <Button icon="list" @click="navigateTo(listPath({ ...chosen, customer: scope }))">{{ $t("inventory.graph.list") }}</Button>
        <Button pressed disabled icon="waypoints" class="hidden !bg-accent-soft !text-accent-text !opacity-100 sm:inline-flex">{{ $t("inventory.graph.graph") }}</Button>
      </div>
    </header>
    <div :class="['graph flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-line', { full }]">
      <div class="flex items-center gap-1.5 p-2 sm:gap-2 sm:p-4">
        <Button icon="search" class="min-w-0 !justify-start sm:w-56 max-sm:flex-1" @click="picking = true">{{ $t("inventory.graph.search") }}</Button>
        <Button icon="list-filter" :pressed="view !== 'all' || !!at" :aria-label="$t('inventory.graph.filters')" class="max-sm:[&_span]:hidden max-sm:!size-9" @click="filter">{{ $t("inventory.graph.filters") }}</Button>
        <Select v-if="!deep" v-model="hops" :aria-label="$t('inventory.graph.depth')" :options="steps" class="w-[6.6rem]" @update:model-value="page = 1" />
        <Button class="ml-auto max-sm:!size-9" square :icon="full ? 'minimize' : 'maximize'" :aria-label="$t(full ? 'inventory.graph.shrink' : 'inventory.graph.full')" @click="full = !full" />
      </div>
      <div v-if="view !== 'all' || at" class="flex flex-wrap items-center gap-2 px-3 pb-2 text-xs text-muted sm:px-4">
        <Button icon="x" size="xs" :aria-label="$t('inventory.graph.clear')" @click="apply('all')">{{ $t(`inventory.graph.views.${view}`) }}</Button>
        <span v-if="at">{{ $t("inventory.graph.past", { date: at }) }}</span>
      </div>
      <div v-if="busy && !model" class="m-auto"><LoadingText /></div>
      <div v-else-if="!model" class="m-auto flex flex-col items-center gap-3 px-4">
        <p v-if="failed" role="alert" class="text-sm text-danger">{{ failed }}</p>
        <Button v-if="failed" @click="load">{{ $t("inventory.graph.retry") }}</Button>
        <Button icon="search" @click="picking = true">{{ $t("inventory.graph.search") }}</Button>
      </div>
      <template v-else>
        <p v-if="!model.edges.length" role="status" class="text-center text-sm text-muted">{{ $t("inventory.graph.none") }}</p>
        <AssetGraphCanvas :data="model" :aria-busy="busy" :class="{ 'pointer-events-none opacity-60': busy }" @explore="explore" @page="page = $event" />
      </template>
    </div>
    <Dialog v-model:open="picking" :title="$t('inventory.graph.search')" :description="whose">
      <AssetPicker :customer="scope" @pick="focus($event.id)" />
    </Dialog>
    <Dialog v-model:open="filtering" :title="$t('inventory.graph.filters')">
      <div class="grid gap-4">
        <Select v-model="draft" :label="$t('inventory.graph.title')" :options="options" />
        <DatePicker v-if="side.may.inside" v-model="day" :label="$t('inventory.graph.when')" :placeholder="$t('inventory.graph.current')" :max="today" :help="$t('inventory.graph.hint')" @update:model-value="$event && draft === 'findings' && (draft = 'all')" />
        <div class="flex justify-between">
          <Button variant="ghost" @click="apply('all')">{{ $t("inventory.graph.clear") }}</Button>
          <Button variant="primary" @click="apply(draft, day)">{{ $t("inventory.graph.apply") }}</Button>
        </div>
      </div>
    </Dialog>
  </section>
</template>

<style scoped>
.graph {
  background-color: color-mix(in srgb, var(--sk-panel) 52%, var(--sk-bg));
  background-image: radial-gradient(color-mix(in srgb, var(--sk-line-strong) 65%, transparent) 0.85px, transparent 1px);
  background-size: 20px 20px;
}
</style>
