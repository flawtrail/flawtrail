<script setup lang="ts">
// The assets that something changed on lately: the last change of each, and who or what says so.
defineProps<{ data: WidgetOf<"assetChanges"> }>();
</script>

<template>
  <HomeCard :title="$t('home.widgets.assetChanges.label')" to="/inventory" :link="$t('inventory.title')">
    <ul class="border-t border-line">
      <HomeAsset v-for="{ asset, change, more } in data" :key="asset.id" :asset="asset" :at="change.at" :to="`/inventory/${asset.id}?tab=history`">
        <span class="line-clamp-2 text-sm text-ink-2 [overflow-wrap:anywhere]">{{ changeText(change) }}</span>
        <template #more><span v-if="changeFrom(change)">{{ changeFrom(change) }}</span><span v-if="more">{{ $t("home.assetChanges.more", { count: more }) }}</span></template>
      </HomeAsset>
    </ul>
  </HomeCard>
</template>
