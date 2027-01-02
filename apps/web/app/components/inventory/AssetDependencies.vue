<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import { Button, Dialog, Icon, LoadingText, TextField } from "@flawtrail/ui";
import type { RelationshipPage } from "../../../server/utils/inventory/relationships";

const props = defineProps<{ asset: AssetDetail; name: string }>();
const emit = defineEmits<{ changed: [] }>();
const here = computed(() => ({ id: props.asset.id, name: props.name }));
const customer = computed(() => props.asset.customer?.id || "own");
const narrow = useMediaQuery("(max-width: 1279px)");
const query = ref("");
const ended = ref(false);
const adding = ref(false);
const reverse = ref(false);
const selected = ref("");
const resetting = ref(false);
const result = shallowRef<RelationshipPage>();
const busy = ref(false);
const failed = ref(false);
function symbol(r: RelationshipPage["items"][number]) {
  if (r.outgoing && r.kind === "stores_in") return "database";
  if (r.outgoing && r.kind === "authenticates_with") return "shield-check";
  if (r.outgoing && r.kind === "runs_on") return "server";
  return ASSET_ICONS[r.asset.type];
}
const groups = computed(() => (["outgoing", "incoming"] as const).map(key => ({
  key, count: result.value?.[key] ?? 0, outgoing: key === "outgoing",
  rows: result.value?.items.filter(r => r.outgoing === (key === "outgoing")) ?? [],
})));
let pending: AbortController | undefined;
let timer: ReturnType<typeof setTimeout>;
async function load(page = 1, prefer = "") {
  clearTimeout(timer);
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  busy.value = true;
  failed.value = false;
  try {
    const next = await api<RelationshipPage>(`/api/inventory/assets/${props.asset.id}/relationships`, {
      query: { q: query.value.trim(), status: ended.value ? "ended" : "active", page }, quiet: true, signal: controller.signal,
    });
    if (controller.signal.aborted) return;
    if (page > 1 && result.value) {
      result.value = { ...result.value, items: result.value.items.concat(next.items), nextPage: next.nextPage };
    } else {
      result.value = next;
      selected.value = narrow.value ? "" : (next.items.find(r => r.id === prefer)?.id || next.items[0]?.id || "");
    }
  } catch { if (!controller.signal.aborted) failed.value = true; }
  finally { if (!controller.signal.aborted) busy.value = false; }
}
watch(query, () => {
  if (resetting.value) return;
  clearTimeout(timer);
  pending?.abort();
  timer = setTimeout(() => load(), 180);
});
watch(ended, () => {
  if (!resetting.value) {
    selected.value = "";
    result.value = undefined;
    void load();
  }
});
onMounted(() => load());
onBeforeUnmount(() => { clearTimeout(timer); pending?.abort(); });
function add(incoming = false) {
  reverse.value = incoming;
  adding.value = true;
}
async function changed(id: string) {
  resetting.value = true;
  adding.value = false;
  selected.value = "";
  query.value = "";
  ended.value = false;
  emit("changed");
  await nextTick();
  resetting.value = false;
  await load(1, id);
}
function graph(direction = "both") {
  void navigateTo({ path: "/inventory/graph", query: { customer: customer.value, asset: props.asset.id, direction } });
}
</script>

<template>
  <section class="grid gap-4" :aria-busy="busy">
    <div class="flex flex-wrap items-center gap-2">
      <TextField v-model="query" class="min-w-0 flex-1 max-sm:order-last max-sm:basis-full" icon="search" :placeholder="$t('inventory.dependencies.search')" :aria-label="$t('inventory.dependencies.search')" :maxlength="200" />
      <Button v-if="asset.may.inside" icon="history" :pressed="ended" :aria-label="$t('inventory.dependencies.ended')" :title="$t('inventory.dependencies.ended')" class="max-sm:!size-10 max-sm:[&_span]:hidden" @click="ended = !ended">{{ $t("inventory.dependencies.ended") }}</Button>
      <Button icon="waypoints" class="max-sm:!min-h-10 max-sm:flex-1" @click="graph()">{{ $t("inventory.dependencies.graph") }}</Button>
      <Button v-if="asset.may.edit" variant="primary" icon="plus" class="max-sm:!min-h-10" @click="add()">{{ $t("inventory.dependencies.add") }}</Button>
    </div>
    <div v-if="ended" class="flex items-center justify-between gap-2 rounded-md bg-sunken px-3 py-1 text-sm">
      {{ $t("inventory.dependencies.past") }}
      <Button icon="x" variant="ghost" square :aria-label="$t('inventory.dependencies.active')" @click="ended = false" />
    </div>
    <Button v-if="failed" icon="refresh-cw" @click="load()">{{ $t("inventory.graph.retry") }}</Button>
    <LoadingText v-else-if="!result" />
    <div v-else class="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
      <div class="grid min-w-0 gap-5">
        <div v-for="group in groups" :key="group.key" class="min-w-0 overflow-hidden rounded-xl border border-line bg-panel">
          <header class="flex items-center gap-2 px-3 py-2.5">
            <span :class="['grid size-7 place-items-center rounded-lg', group.outgoing ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-success']">
              <Icon :name="group.outgoing ? 'arrow-up' : 'arrow-down'" class="rotate-45" :size="17" />
            </span>
            <h2 class="text-[15px] font-semibold">{{ $t(`inventory.dependencies.${group.key}`) }}</h2>
            <span class="rounded-full bg-sunken px-2 py-0.5 text-xs text-muted">{{ group.count }}</span>
            <div class="ml-auto flex">
              <Button v-if="group.count && !ended" class="max-sm:!size-10" square variant="ghost" icon="waypoints" :aria-label="$t(group.outgoing ? 'inventory.dependencies.graphOut' : 'inventory.dependencies.graphIn')" :title="$t(group.outgoing ? 'inventory.dependencies.graphOut' : 'inventory.dependencies.graphIn')" @click="graph(group.key)" />
              <Button v-if="asset.may.edit && !ended" class="max-sm:!size-10" square icon="plus" variant="ghost" :aria-label="$t(group.outgoing ? 'inventory.dependencies.addOut' : 'inventory.dependencies.addIn')" :title="$t(group.outgoing ? 'inventory.dependencies.addOut' : 'inventory.dependencies.addIn')" @click="add(!group.outgoing)" />
            </div>
          </header>
          <button v-for="r in group.rows" :key="r.id" type="button" :aria-pressed="selected === r.id" :class="['flex w-full items-center gap-3 border-t border-line px-3 py-3.5 text-left hover:bg-hover', selected === r.id && 'bg-accent-soft shadow-[inset_3px_0_var(--sk-accent)]']" @click="selected = r.id">
            <span :class="['grid size-9 shrink-0 place-items-center rounded-lg', r.kind === 'authenticates_with' ? 'bg-sunken text-success' : r.kind === 'stores_in' || r.kind === 'runs_on' ? 'bg-sunken text-info' : 'bg-accent-soft text-accent-text']"><Icon :name="symbol(r)" :size="18" /></span>
            <span class="min-w-0 flex-1">
              <strong class="block truncate text-sm font-semibold">{{ r.asset.name }}</strong>
              <span class="mt-0.5 block truncate text-xs text-muted">{{ group.outgoing ? $t(`inventory.graph.edge.${r.kind}`) : $t(`inventory.dependencies.inverse.${r.kind}`) }}{{ r.note ? ' · ' + r.note : '' }}</span>
            </span>
            <span v-if="asset.may.inside" class="rounded-md bg-sunken px-1.5 py-1 text-[11px] font-medium text-muted">{{ relationshipSource(r.source) }}</span>
            <Icon name="chevron-right" class="shrink-0 text-muted" :size="15" />
          </button>
          <p v-if="!group.count" class="border-t border-line px-4 py-6 text-center text-sm text-muted">{{ $t(query ? "inventory.dependencies.noMatch" : "inventory.graph.none") }}</p>
        </div>
        <Button v-if="result.nextPage" :loading="busy" @click="load(result.nextPage)">{{ $t("inventory.dependencies.more") }}</Button>
      </div>
      <aside v-if="selected && !narrow" class="min-w-0 rounded-xl border border-line bg-panel p-4">
        <h2 class="mb-4 font-semibold">{{ $t("inventory.dependencies.relationship") }}</h2>
        <RelationshipDetails :asset="here" :id="selected" :edit="asset.may.edit" :inside="asset.may.inside" @changed="changed" />
      </aside>
      <Dialog v-if="selected && narrow" open :title="$t('inventory.dependencies.relationship')" @update:open="!$event && (selected = '')">
        <RelationshipDetails :asset="here" :id="selected" :edit="asset.may.edit" :inside="asset.may.inside" @changed="changed" />
      </Dialog>
    </div>
    <RelationshipEditor v-if="adding" :asset="here" :customer="customer" :incoming="reverse" @close="adding = false" @saved="changed" />
  </section>
</template>
