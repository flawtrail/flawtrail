<script setup lang="ts">
import { useIntervalFn } from "@vueuse/core";
import { Button, Dialog, EmptyState, LoadingText, Sheet, toast } from "@flawtrail/ui";

// Where the inventory gets what it knows from, and how that goes. What each source may do is set under Settings.

const route = useRoute();
const inventory = useInventory();
const customer = computed(() => inventory.customer.value ?? "own");
const whose = computed(() => inventory.side.value.customers.find((c) => c.id === customer.value)?.name || $t("inventory.side.own"));
const manage = computed(() => inventory.side.value.may.manage);
useHead({ title: () => `${$t("inventory.sources.title")}, ${whose.value}` });
const { data, error, refresh } = canFail(await useFetch("/api/inventory/sources", { key: "inventory-sources", query: computed(() => ({ customer: customer.value })) }));
const items = computed(() => (data.value?.items ?? []) as SourceOnPage[]);
const here = computed(() => items.value.filter((s) => s.here));
const others = computed(() => items.value.filter((s) => !s.here));

// ── One that runs: how far it is ──
const running = computed(() => items.value.some((s) => s.runs.some((r) => r.state === "running" || r.state === "queued")));
const { pause, resume } = useIntervalFn(() => void refresh(), 3000, { immediate: false });
onMounted(() => watch(running, (on) => (on ? resume() : pause()), { immediate: true }));

// ── What can be done ──
const busy = ref<string | null>(null);
const asked = ref<SourceOnPage | null>(null);
const asking = ref(false);
async function act(s: SourceOnPage, work: () => Promise<unknown>, said: string, more?: string) {
  if (busy.value) return;
  busy.value = s.id;
  try {
    await work();
    asking.value = false;
    toast.success(said, more ? { description: more } : undefined);
    await refresh();
  } catch {
    // Said already.
  } finally {
    busy.value = null;
  }
}
function setState(s: SourceOnPage, state: "active" | "paused" | "disconnected", sure = false) {
  if (state === "disconnected" && !sure) return void ((asked.value = s), (asking.value = true));
  const again = s.state === "disconnected" && state === "active";
  const said = state === "active" ? $t(again ? "inventory.sources.connected" : "inventory.sources.resumed", { name: s.name }) : state === "paused" ? $t("inventory.sources.paused", { name: s.name }) : $t("inventory.sources.disconnected", { name: s.name });
  void act(s, async () => {
    await api(`/api/inventory/sources/${s.id}/state`, { method: "POST", body: { state } });
    // It reaches nobody's inventory until somebody says so.
    if (again) await navigateTo(`/settings/inventory?tab=sources&source=${s.id}`);
  }, said, again ? $t("inventory.sources.connectNext") : undefined);
}
const retry = (s: SourceOnPage) => act(s, () => api(`/api/inventory/sources/${s.id}/retry`, { method: "POST" }), $t("inventory.sources.retried"));

// ── All runs of one ──
const all = ref<SourceOnPage | null>(null);
const allOpen = ref(false);
const runs = ref<RunOnPage[]>([]);
const next = ref<string | null>(null);
const loading = ref(false);
async function older(first = false) {
  if (!all.value || loading.value) return;
  loading.value = true;
  try {
    const r = await api<{ runs: RunOnPage[]; next: string | null }>(`/api/inventory/sources/${all.value.id}`, { query: { customer: customer.value, before: first ? undefined : (next.value ?? undefined) } });
    runs.value = first ? r.runs : [...runs.value, ...r.runs];
    next.value = r.next;
  } catch {
    // Said already.
  } finally {
    loading.value = false;
  }
}
function showAll(s: SourceOnPage) {
  all.value = s;
  runs.value = [];
  next.value = null;
  allOpen.value = true;
  void older(true);
}
const severalWhose = computed(() => new Set(runs.value.map((r) => r.customer.id)).size > 1);

// ── A link can lead to one run, from the audit log, or to one source ──
const run = ref<{ source: { name: string }; run: RunOnPage } | null>(null);
const runOpen = computed({ get: () => !!run.value, set: (on) => { if (!on) (run.value = null), void navigateTo({ query: { ...route.query, run: undefined } }, { replace: true }); } });
onMounted(async () => {
  const { run: id, source } = route.query;
  if (typeof source === "string") document.querySelector(`[data-source="${CSS.escape(source)}"]`)?.scrollIntoView({ block: "start" });
  if (typeof id !== "string") return;
  const found = await api<{ source: { name: string }; run: RunOnPage }>(`/api/inventory/runs/${encodeURIComponent(id)}`, { errorTitle: $t("inventory.sources.run.failedLoad") }).catch(() => null);
  if (!found) return;
  const theirs = found.run.customer.id ?? "own";
  if (theirs !== customer.value) await navigateTo({ query: { ...route.query, customer: theirs } }, { replace: true });
  run.value = found;
});
</script>

<template>
  <PageBody width="xl">
    <BackLink :to="listPath({ customer })" :label="$t('inventory.review.back', { name: whose })" />
    <PageHeader :title="$t('inventory.sources.title')" :description="$t('inventory.sources.help')" />
    <LoadFailed v-if="error && !data" :title="$t('inventory.sources.failed')" :again="refresh" />
    <EmptyState v-else-if="!items.length" icon="plug" :title="$t('inventory.sources.none')" :description="$t('inventory.sources.noneHelp')" />
    <div v-else class="flex flex-col gap-4">
      <SourceCard v-for="s in here" :key="s.id" :source="s" :customer="customer" :manage="manage" :busy="busy === s.id" @state="(to) => setState(s, to)" @retry="retry(s)" @all="showAll(s)" />
      <template v-if="others.length">
        <div class="pt-3"><h2 class="text-md font-semibold text-ink">{{ $t("inventory.sources.others") }}</h2><p class="mt-0.5 text-sm text-muted">{{ $t("inventory.sources.othersHelp") }}</p></div>
        <SourceCard v-for="s in others" :key="s.id" :source="s" :customer="customer" :manage="manage" :busy="busy === s.id" @state="(to) => setState(s, to)" @retry="retry(s)" @all="showAll(s)" />
      </template>
    </div>

    <Dialog v-model:open="asking" size="sm" :title="$t('inventory.sources.askDisconnect', { name: asked?.name ?? '' })" :description="$t('inventory.sources.disconnectHelp')">
      <template #footer>
        <Button variant="ghost" @click="asking = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="danger" :loading="!!busy" @click="asked && setState(asked, 'disconnected', true)">{{ $t("inventory.sources.disconnect") }}</Button>
      </template>
    </Dialog>
    <Sheet v-model:open="allOpen" :title="$t('inventory.sources.runsOf', { name: all?.name ?? '' })" width-class="w-[min(96vw,860px)]">
      <div class="@container/page px-5 py-3">
        <SourceRuns :runs="runs" :whose="severalWhose" />
        <LoadingText v-if="loading && !runs.length">{{ $t("app.filter.loading") }}</LoadingText>
        <Button v-if="next" size="sm" class="mt-3" :loading="loading" @click="older()">{{ $t("inventory.sources.older") }}</Button>
      </div>
    </Sheet>
    <Sheet v-model:open="runOpen" :title="run?.source.name ?? ''" width-class="w-[min(96vw,860px)]">
      <div v-if="run" class="@container/page px-5 py-3"><SourceRuns :runs="[run.run]" :first="run.run.id" /></div>
    </Sheet>
  </PageBody>
</template>
