<script setup lang="ts">
import { EmptyState } from "@flawtrail/ui";
// What a name points to, now and before. Those that ended come last.
const props = defineProps<{ asset: AssetDetail }>();
const records = computed(() => [...props.asset.dns].sort((a, b) => Number(!!a.endedAt) - Number(!!b.endedAt)));
const target = (value: string) => props.asset.relations.find((r) => r.asset.key === value)?.asset.id;
</script>

<template>
  <EmptyState v-if="!records.length" icon="globe" :title="$t('inventory.dns.none')" :description="$t('inventory.dns.noneHelp')" />
  <table v-else class="sk-table sk-directory table-fixed [--sk-row-height:2.75rem]" :aria-label="$t('inventory.asset.tabs.dns')">
    <thead><tr><th class="w-20">{{ $t("inventory.dns.type") }}</th><th>{{ $t("inventory.dns.value") }}</th><th class="w-24 text-right max-sm:hidden">{{ $t("inventory.dns.ttl") }}</th><th class="w-32 max-sm:hidden">{{ $t("inventory.ports.source") }}</th><th class="w-36">{{ $t("inventory.list.lastSeen") }}</th></tr></thead>
    <tbody>
      <tr v-for="d in records" :key="d.id" :class="d.endedAt && 'text-muted'">
        <td class="font-mono text-[0.78125rem]">{{ d.type }}</td>
        <td :class="['font-mono text-[0.78125rem] [overflow-wrap:anywhere]', !d.endedAt && 'text-ink']"><NuxtLink v-if="target(d.value)" :to="`/inventory/${target(d.value)}`" class="hover:underline">{{ d.value }}</NuxtLink><template v-else>{{ d.value }}</template></td>
        <td class="text-right tabular-nums text-muted max-sm:hidden">{{ d.ttl ? formatNumber(d.ttl) : "" }}</td>
        <td class="max-w-0 truncate text-muted max-sm:hidden">{{ d.source }}</td>
        <td class="whitespace-nowrap text-muted" :title="fullDate(d.lastSeenAt)">{{ d.endedAt ? $t("inventory.dns.until", { date: formatDate(d.endedAt) }) : timeAgo(d.lastSeenAt) }}</td>
      </tr>
    </tbody>
  </table>
</template>
