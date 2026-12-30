<script setup lang="ts">
import type { AssetType } from "@flawtrail/core/inventory";

// What was found lately, the newest first, and from where it can be reached.
const props = defineProps<{ data: WidgetOf<"newAssets"> }>();
/** Where they are in the list. Addresses and hosts are the first tab. */
const TABS = [["hosts", ["ip", "host", "device"]], ["domains", ["domain"]], ["applications", ["application"]]] as const satisfies [ListTab, AssetType[]][];
const all = computed(() => {
  const tab = TABS.find(([, types]) => types.some((t) => props.data.types.includes(t)))?.[0];
  return props.data.of && tab ? listPath({ customer: props.data.of, tab, first: String(props.data.days) }) : null;
});
</script>

<template>
  <HomeCard :title="$t('home.widgets.newAssets.label')" :about="data.total ? $t('home.newAssets.found', { count: data.total, days: data.days }) : undefined" :to="all ?? '/inventory'" :link="all ? undefined : $t('inventory.title')">
    <ul v-if="data.items.length" class="border-t border-line">
      <HomeAsset v-for="a in data.items" :key="a.id" :asset="a" :at="a.at" :to="`/inventory/${a.id}`">
        <template v-if="a.type !== 'network'" #more><ExposureLabel :exposure="a.exposure" alone /></template>
      </HomeAsset>
    </ul>
    <p v-else class="border-t border-line p-5 text-sm text-muted">{{ $t("home.newAssets.empty", { count: data.days }) }}</p>
  </HomeCard>
</template>
