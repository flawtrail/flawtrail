<script setup lang="ts">
import { EmptyState } from "@flawtrail/ui";
// The addresses that a name leads to, or that an application runs on.
defineProps<{ hosts: AssetDetail["relations"] }>();
</script>

<template>
  <EmptyState v-if="!hosts.length" icon="server" :title="$t('inventory.hostsOf.none')" :description="$t('inventory.hostsOf.noneHelp')" />
  <table v-else class="sk-table sk-directory table-fixed [--sk-row-height:2.75rem]" :aria-label="$t('inventory.asset.tabs.hosts')">
    <thead><tr><th class="w-40">{{ $t("inventory.list.address") }}</th><th>{{ $t("inventory.facts.hostname") }}</th><th class="w-[26%] max-sm:hidden">{{ $t("inventory.facts.provider") }}</th><th class="w-44 max-sm:hidden">{{ $t("inventory.list.exposure") }}</th><th class="w-28">{{ $t("inventory.list.lastSeen") }}</th></tr></thead>
    <tbody>
      <tr v-for="h in hosts" :key="h.id" :data-href="`/inventory/${h.asset.id}`" @click="navigateTo(`/inventory/${h.asset.id}`)">
        <td class="max-w-0"><NuxtLink :to="`/inventory/${h.asset.id}`" class="block font-mono text-[0.78125rem] leading-4 font-medium break-all text-ink hover:underline" @click.stop>{{ h.asset.key }}</NuxtLink></td>
        <td class="max-w-0 truncate text-ink-2">{{ h.asset.hostname }}</td>
        <td class="max-w-0 truncate text-ink-2 max-sm:hidden">{{ [h.asset.provider, h.asset.region].filter(Boolean).join(", ") }}</td>
        <td class="max-sm:hidden"><ExposureLabel :exposure="h.asset.exposure" /></td>
        <td class="whitespace-nowrap text-muted" :title="fullDate(h.lastSeenAt)">{{ timeAgo(h.lastSeenAt) }}</td>
      </tr>
    </tbody>
  </table>
</template>
