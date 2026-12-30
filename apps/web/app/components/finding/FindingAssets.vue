<script setup lang="ts">
import { Button, Icon, Select, toast } from "@flawtrail/ui";
import type { PickerItem } from "~/utils/finding-types";

// The assets in the inventory that a finding affects: all of one, or one service or page of it. People who don't see the
// inventory don't get this at all.
const props = defineProps<{ findingId: string; assets: FindingAssetList | null; /** Whether the assistant may read this finding. */ ai?: boolean }>();
const emit = defineEmits<{ changed: [] }>();
const items = computed(() => props.assets?.items ?? []);
type Linked = FindingAssetList["items"][number];
const may = computed(() => !!props.assets?.may.link);
const sending = ref(false);
const affected = ref(false);
const { can } = useMe();
const url = (link = "") => `/api/findings/${props.findingId}/assets${link && `/${link}`}`;

async function search(q: string): Promise<PickerItem[]> {
  const found = await $fetch(`/api/findings/${props.findingId}/assets/search`, { query: { q } });
  return found.items.map((a) => ({ value: a.id, label: a.key, hint: a.hostname || a.name, icon: ASSET_ICONS[a.type as "ip"], mono: true }));
}
async function add(assetId: string | null) {
  if (!assetId) return;
  await api(url(), { method: "POST", body: { assetId } });
  emit("changed");
}
async function remove(l: Linked) {
  await api(url(l.link), { method: "DELETE" });
  toast.success($t("inventory.affected.removed", { name: l.asset.key }));
  emit("changed");
}

/** "<service>/<endpoint>", or nothing for all of it. */
const partOf = (l: Linked) => (l.service ? `${l.service.id}/${l.endpoint?.id ?? ""}` : "");
const parts = (l: Linked) => [
  { value: "", label: $t("inventory.affected.whole") },
  ...l.services.flatMap((s) => [{ value: `${s.id}/`, label: [`${s.port}/${s.transport}`, serviceName(s.name)].filter(Boolean).join(" ") }, ...s.endpoints.map((e) => ({ value: `${s.id}/${e.id}`, label: `${s.port}/${s.transport} ${e.host}${e.path}` }))]),
];
async function narrow(l: Linked, part: string) {
  const [serviceId, endpointId] = part.split("/");
  await api(url(l.link), { method: "PATCH", body: { serviceId: serviceId || null, endpointId: endpointId || null } });
  emit("changed");
}
</script>

<template>
  <section v-if="assets?.sees && (may || items.length)" class="border-t border-line py-4" aria-labelledby="finding-assets">
    <h2 id="finding-assets" class="mb-1.5 text-[0.8125rem] font-semibold text-ink">{{ $t("inventory.affected.title") }}</h2>
    <ul v-if="items.length" class="-mx-2 mb-1.5">
      <li v-for="l in items" :key="l.link" class="group/asset flex items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-hover">
        <Icon :name="ASSET_ICONS[l.asset.type]" :size="14" class="mt-[3px] shrink-0 text-muted" />
        <div class="min-w-0 flex-1">
          <NuxtLink :to="`/inventory/${l.asset.id}${l.service ? '?tab=ports' : ''}`" class="flex flex-wrap items-baseline gap-x-2 text-ink hover:underline"><span class="font-mono text-[0.8125rem] [overflow-wrap:anywhere]">{{ l.asset.key }}</span><span v-if="l.asset.hostname || l.asset.name" class="text-xs text-muted [overflow-wrap:anywhere]">{{ l.asset.hostname || l.asset.name }}</span></NuxtLink>
          <Select v-if="may && l.services.length" :model-value="partOf(l)" size="xs" variant="words" :aria-label="$t('inventory.affected.part', { name: l.asset.key })" :options="parts(l)" class="mt-0.5" content-class="min-w-56" @update:model-value="(v) => v !== partOf(l) && narrow(l, v ?? '')" />
          <p v-else-if="l.service" class="mt-0.5 font-mono text-xs text-muted">{{ l.service.port }}/{{ l.service.transport }}<template v-if="l.endpoint">{{ ` ${l.endpoint.host}${l.endpoint.path}` }}</template></p>
          <p v-if="l.was" class="mt-0.5 text-xs text-muted">{{ $t("inventory.affected.was", { product: l.was }) }}</p>
        </div>
        <Button v-if="may" size="xs" variant="ghost" square icon="x" class="-my-0.5 opacity-0 group-hover/asset:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" :aria-label="$t('inventory.affected.remove', { name: l.asset.key })" @click="remove(l)" />
      </li>
    </ul>
    <p v-else class="mb-2 text-sm text-muted">{{ $t("inventory.affected.none") }}</p>
    <div v-if="may" class="flex flex-wrap items-center gap-x-1 gap-y-2">
      <FindingSearchPicker :search="search" :placeholder="$t('inventory.affected.find')" :empty="$t('inventory.affected.empty')" @select="add"><Button size="sm" icon="plus">{{ $t("inventory.affected.add") }}</Button></FindingSearchPicker>
      <Button size="sm" variant="ghost" icon="shield-alert" @click="affected = true">{{ $t("inventory.ask.open") }}</Button>
      <Button v-if="assets.may.update" size="sm" variant="ghost" icon="upload" @click="sending = true">{{ $t("inventory.gives.open") }}</Button>
    </div>
    <LazyFindAffected v-if="affected" v-model:open="affected" :customer="assets.customer" :finding-id="findingId" :ai="!!ai" :shares="can('inventory.edit')" @linked="emit('changed')" />
    <LazyFindingInventoryDialog v-if="sending" :finding-id="findingId" @close="sending = false" @sent="emit('changed')" />
  </section>
</template>
