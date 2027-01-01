<script setup lang="ts">
import { Button, Select, toast } from "@flawtrail/ui";
import type { observations } from "../../../server/utils/inventory/observations";

type Page = Awaited<ReturnType<typeof observations>>;
type Item = Page["items"][number];
const props = defineProps<{ asset: AssetDetail }>();
const emit = defineEmits<{ changed: [] }>();
const url = computed(() => `/api/inventory/assets/${props.asset.id}/observations`);
const filter = ref("all");
const filterKeys = ["all", "active", "open", "acknowledged", "resolved", "recorded"] as const;
const filters = computed(() => filterKeys.map(value => ({ value, label: $t(`inventory.observations.${value}`) })));
const result = shallowRef<Page>();
const detail = shallowRef<Page>();
const selected = ref("");
const busy = ref(false);
const loading = ref(false);
const failed = ref(false);
const stamp = (at: string) => formatDate(at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
function status(s: string) {
  if (s === "recorded") return $t("inventory.observations.record");
  if (s === "acknowledged" || s === "resolved" || s === "detected" || s === "changed" || s === "reopened")
    return $t(`inventory.observations.${s}`);
  return s;
}
let controller: AbortController | undefined;

async function load(id = "", page = 1) {
  controller?.abort();
  const request = controller = new AbortController();
  failed.value = false;
  loading.value = true;
  selected.value = id;
  if (page === 1) {
    detail.value = undefined;
    if (!id) result.value = undefined;
  }
  try {
    const next = await api<Page>(url.value, {
      query: id ? { observationId: id, historyPage: page } : { status: filter.value, page },
      signal: request.signal, quiet: true,
    });
    if (request.signal.aborted) return;
    if (id) detail.value = { ...next, history: [...(detail.value?.history ?? []), ...next.history] };
    else {
      const items = new Map([...(result.value?.items ?? []), ...next.items].map(i => [i.id, i]));
      result.value = { ...next, items: [...items.values()] };
    }
  } catch {
    if (!request.signal.aborted) failed.value = true;
  } finally {
    if (!request.signal.aborted) loading.value = false;
  }
}
function toggle(id: string) {
  if (selected.value !== id) return void load(id);
  controller?.abort();
  selected.value = "";
  loading.value = failed.value = false;
  detail.value = undefined;
}
async function review(item: Item) {
  if (busy.value) return;
  busy.value = true;
  try {
    await api(url.value, { method: "POST", body: { observationId: item.id, revision: item.revision,
      action: item.status === "open" ? "acknowledge" : "reopen" } });
    toast.success($t("inventory.observations.reviewed"));
    emit("changed");
  } finally {
    busy.value = false;
    await load();
  }
}
onMounted(() => load());
watch([filter, url], () => load());
onBeforeUnmount(() => controller?.abort());
</script>

<template>
  <section class="grid min-w-0 gap-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-base font-semibold">{{ $t("inventory.observations.title") }}</h2>
      <Select v-model="filter" class="min-w-44 max-sm:w-full" :options="filters" :aria-label="$t('inventory.observations.filter')" />
    </div>
    <div v-if="failed" role="alert" class="flex flex-wrap items-center gap-3 text-sm">
      {{ $t("inventory.observations.failed") }}
      <Button icon="refresh-cw" @click="load(selected)">{{ $t("inventory.graph.retry") }}</Button>
    </div>
    <p v-if="loading && !selected" role="status" class="text-sm text-muted">{{ $t("inventory.observations.load") }}</p>
    <p v-else-if="!failed && !result?.items.length" class="rounded-xl border border-line p-8 text-center text-muted">{{ $t("inventory.observations.none") }}</p>
    <article v-for="item in result?.items" :key="item.id" class="min-w-0 rounded-xl border border-line bg-panel [overflow-wrap:anywhere]">
      <header class="flex flex-wrap items-center gap-2 px-4 pt-4">
        <span v-if="item.port" class="rounded-md bg-sunken px-2 py-1 font-mono text-xs font-semibold">{{ item.port }}/{{ item.transport }}</span>
        <h3 class="min-w-0 flex-1 text-sm font-semibold">{{ item.title }}</h3>
        <span class="ml-auto rounded-full px-2.5 py-1 text-xs font-medium" :class="item.status === 'open' ? 'bg-warning-soft text-warning' : item.status === 'resolved' ? 'bg-success-soft text-success' : 'bg-accent-soft text-accent-text'">{{ item.status === "open" ? $t("inventory.observations.needsReview") : status(item.status) }}</span>
      </header>
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 pt-2 text-xs text-muted">
        <span class="font-medium text-ink-2">{{ item.source }}</span>
        <span>·</span><span>{{ $t("inventory.observations.first") }} {{ stamp(item.firstAt) }}</span>
        <span class="max-sm:hidden">·</span><span>{{ $t("inventory.observations.last") }} {{ stamp(item.lastAt) }}</span>
      </div>
      <dl class="mx-4 my-4 grid gap-3 rounded-lg bg-sunken px-4 py-3 sm:grid-cols-2">
        <div v-for="field in (['expected', 'observed'] as const)" :key="field">
          <dt class="mb-1 text-xs text-muted">{{ $t(`inventory.observations.${field}`) }}</dt>
          <dd class="text-sm font-medium">{{ item[field] }}</dd>
        </div>
      </dl>
      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2">
        <Button icon="history" variant="ghost" :aria-expanded="selected === item.id" @click="toggle(item.id)">
          {{ $t(selected === item.id ? "inventory.observations.close" : "inventory.observations.history") }}
        </Button>
        <Button v-if="asset.may.edit && ['open','acknowledged'].includes(item.status)" :disabled="busy" :icon="item.status === 'open' ? 'check' : 'refresh-cw'" :title="$t(item.status === 'open' ? 'inventory.observations.help' : 'inventory.observations.ackHelp')" @click="review(item)">
          {{ $t(item.status === "open" ? "inventory.observations.ack" : "inventory.observations.reopen") }}
        </Button>
      </div>
      <div v-if="selected === item.id" class="border-t border-line px-5 py-4">
        <ol class="grid gap-4">
          <li v-for="entry in detail?.history" :key="entry.revision" class="relative ml-1 border-l-2 border-line pl-4 text-[13px]">
            <span class="absolute -left-[5px] top-1.5 size-2 rounded-full bg-accent" />
            <div class="flex flex-wrap items-center gap-x-2">
              <strong class="font-semibold">{{ status(entry.action) }}</strong>
              <span class="text-xs text-muted">{{ entry.actor || item.source }} · {{ stamp(entry.at) }}</span>
            </div>
            <p class="mt-1 text-ink-2">{{ entry.details.expected }} → {{ entry.details.observed }}</p>
          </li>
        </ol>
        <p v-if="loading" role="status" class="text-muted">{{ $t("inventory.observations.load") }}</p>
        <Button v-if="detail?.nextHistoryPage" :disabled="loading" @click="load(item.id, detail.nextHistoryPage)">{{ $t("inventory.observations.more") }}</Button>
      </div>
    </article>
    <Button v-if="result?.nextPage" :disabled="loading" @click="load('', result.nextPage)">{{ $t("inventory.observations.more") }}</Button>
  </section>
</template>
