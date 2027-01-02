<script setup lang="ts">
import { Button, ErrorText, LoadingText, toast } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// One change in full: what it was and what it became, the delivery that it came with, and the source's own words.
const props = defineProps<{ change: string; asset: Pick<AssetDetail, "id" | "revision" | "may"> }>();
const emit = defineEmits<{ changed: [] }>();
type Details = InternalApi["/api/inventory/assets/:id/history/:change"]["get"];
type RecordText = InternalApi["/api/inventory/records/:id"]["get"];
const { data, error, refresh } = canFail(useFetch<Details>(() => `/api/inventory/assets/${props.asset.id}/history/${props.change}`, { lazy: true, server: false }));
const two = computed(() => !!data.value && ["changed", "filled", "service", "exposure", "tag"].includes(data.value.kind));
const sides = computed(() => (data.value ? ([["before", data.value.before], ["after", data.value.after]] as const).map(([side, value]) => ({ side, value })) : []));
const empty = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? false : fieldText(v) === "");
type Port = { state?: string; name?: string; product?: string; version?: string };
type Reach = { level?: string; via?: string };

const busy = ref("");
async function goBack(side: "before" | "after") {
  busy.value = side;
  try {
    await api(`/api/inventory/assets/${props.asset.id}/facts`, { method: "POST", body: { revision: props.asset.revision, from: { change: props.change, side } } });
    toast.success($t("inventory.form.saved"));
  } catch {
    // Said already.
  } finally {
    busy.value = "";
    emit("changed");
  }
}

// What a source sent can be large, and is seldom looked at.
const record = ref<RecordText | null>(null);
const noRecord = ref("");
/** With a line for each thing in it, where it is JSON. */
const body = computed(() => {
  try {
    return JSON.stringify(JSON.parse(record.value!.body), null, 2);
  } catch {
    return record.value?.body ?? "";
  }
});
async function open() {
  busy.value = "record";
  noRecord.value = "";
  try {
    record.value = await api<RecordText>(`/api/inventory/records/${data.value!.record!.id}`, { quiet: true });
  } catch (e) {
    noRecord.value = errorMessage(e);
  } finally {
    busy.value = "";
  }
}
</script>

<template>
  <LoadFailed v-if="error" :title="$t('inventory.history.failed')" :again="refresh" compact />
  <LoadingText v-else-if="!data">{{ $t("app.filter.loading") }}</LoadingText>
  <div v-else class="flex flex-col gap-3 text-sm">
    <dl v-if="two" class="grid overflow-hidden rounded-md border border-line bg-panel max-sm:divide-y max-sm:divide-line sm:grid-cols-2 sm:divide-x sm:divide-line">
      <div v-for="s in sides" :key="s.side" class="min-w-0 px-3 py-2">
        <dt class="text-xs text-muted">{{ $t(`inventory.history.${s.side}`) }}</dt>
        <dd class="mt-0.5 text-ink [overflow-wrap:anywhere]">
          <span v-if="s.value === null || empty(s.value)" class="text-muted">{{ $t("inventory.review.empty") }}</span>
          <template v-else-if="data.kind === 'service'">{{ stateText((s.value as Port).state ?? "open") }}<span v-if="serviceText(s.value as Port)" class="ml-3 text-ink-2">{{ serviceText(s.value as Port) }}</span></template>
          <span v-else-if="data.kind === 'exposure'" class="flex flex-wrap items-center gap-x-3"><ExposureLabel :exposure="((s.value as Reach).level ?? 'unknown') as 'unknown'" /><span v-if="(s.value as Reach).via" class="font-mono text-[0.78125rem] text-ink-2">{{ (s.value as Reach).via }}</span></span>
          <span v-else class="whitespace-pre-line">{{ fieldText(s.value) }}</span>
        </dd>
        <dd v-if="data.back[s.side]" class="mt-1.5"><Button size="xs" :loading="busy === s.side" :disabled="!!busy" @click="goBack(s.side)">{{ $t("inventory.history.goBack") }}</Button></dd>
      </div>
    </dl>
    <dl class="flex flex-col gap-1 [--fact-label:7rem]">
      <InventoryFact :label="$t('inventory.history.seenAt')"><time :datetime="data.observedAt">{{ fullDate(data.observedAt) }}</time></InventoryFact>
      <InventoryFact :label="$t('inventory.history.savedAt')"><time :datetime="data.at">{{ fullDate(data.at) }}</time></InventoryFact>
      <InventoryFact v-if="data.source" :label="$t('inventory.review.source')">{{ data.source.name }}</InventoryFact>
      <InventoryFact v-if="data.by" :label="$t('inventory.history.by')">{{ data.by.name }}</InventoryFact>
      <InventoryFact v-if="data.run?.fileName" :label="$t('inventory.history.file')">{{ data.run.fileName }}</InventoryFact>
    </dl>
    <section v-if="data.record">
      <Button v-if="!record" size="xs" icon="file-code-2" :loading="busy === 'record'" :disabled="!!busy" @click="open">{{ $t("inventory.history.record", { source: data.source?.name ?? "" }) }}</Button>
      <template v-else>
        <h3 class="font-medium text-ink">{{ $t("inventory.history.recordOf", { source: data.source?.name ?? "" }) }}</h3>
        <div v-if="record.cut.length" class="mt-1 text-warning">{{ $t("inventory.history.cut", { count: record.cut.length }) }} <span class="font-mono text-[0.78125rem] [overflow-wrap:anywhere]">{{ record.cut.join(", ") }}</span></div>
        <div v-if="record.removed.length" class="mt-1 text-ink-2">{{ $t("inventory.history.removed", { count: record.removed.length }) }} <span class="font-mono text-[0.78125rem] [overflow-wrap:anywhere]">{{ record.removed.join(", ") }}</span></div>
        <!-- Only ever text: it is somebody else's. -->
        <pre class="sk-scroll mt-1.5 max-h-96 overflow-auto rounded-md border border-line bg-sunken px-3 py-2 font-mono text-[0.75rem] leading-relaxed whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]" tabindex="0" :aria-label="$t('inventory.history.recordOf', { source: data.source?.name ?? '' })">{{ body }}</pre>
      </template>
      <ErrorText v-if="noRecord" class="mt-1.5">{{ noRecord }}</ErrorText>
    </section>
  </div>
</template>
