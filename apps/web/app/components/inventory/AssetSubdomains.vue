<script setup lang="ts">
import { EmptyState } from "@flawtrail/ui";
defineProps<{ asset: AssetDetail }>();
</script>

<template>
  <EmptyState v-if="!asset.subdomains.length" icon="globe" :title="$t('inventory.subdomains.none')" :description="$t('inventory.subdomains.noneHelp')" />
  <table v-else class="sk-table sk-directory table-fixed [--sk-row-height:2.75rem]" :aria-label="$t('inventory.asset.tabs.subdomains')">
    <thead><tr><th>{{ $t("inventory.list.domain") }}</th><th class="w-44">{{ $t("inventory.list.exposure") }}</th><th class="w-28 max-sm:hidden">{{ $t("inventory.list.lastSeen") }}</th></tr></thead>
    <tbody>
      <tr v-for="d in asset.subdomains" :key="d.id" :data-href="`/inventory/${d.id}`" @click="navigateTo(`/inventory/${d.id}`)">
        <td class="max-w-0"><NuxtLink :to="`/inventory/${d.id}`" class="block truncate font-mono text-[0.78125rem] font-medium text-ink hover:underline" @click.stop>{{ d.key }}</NuxtLink></td>
        <td><ExposureLabel :exposure="d.exposure" /></td>
        <td class="whitespace-nowrap text-muted max-sm:hidden" :title="fullDate(d.lastSeenAt)">{{ timeAgo(d.lastSeenAt) }}</td>
      </tr>
    </tbody>
  </table>
</template>
