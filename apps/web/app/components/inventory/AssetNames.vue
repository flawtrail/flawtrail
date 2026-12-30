<script setup lang="ts">
import { EmptyState } from "@flawtrail/ui";
const props = defineProps<{ asset: AssetDetail }>();
const how = (n: AssetDetail["names"][number]) => n.how.map((h) => (h === "endpoint" ? $t("inventory.names.endpoint", { ports: formatList(n.ports) }) : $t(`inventory.names.${h}`))).join(", ");
const names = computed(() => props.asset.names);
</script>

<template>
  <EmptyState v-if="!names.length" icon="globe" :title="$t('inventory.names.none')" :description="$t('inventory.names.noneHelp')" />
  <table v-else class="sk-table sk-directory table-fixed [--sk-row-height:2.75rem]" :aria-label="$t('inventory.asset.tabs.names')">
    <thead><tr><th>{{ $t("inventory.names.name") }}</th><th class="w-[34%] max-sm:hidden">{{ $t("inventory.names.how") }}</th><th class="w-32">{{ $t("inventory.list.lastSeen") }}</th></tr></thead>
    <tbody>
      <tr v-for="n in names" :key="n.name">
        <td class="font-mono text-[0.78125rem] text-ink [overflow-wrap:anywhere]"><NuxtLink v-if="n.id" :to="`/inventory/${n.id}`" class="font-medium hover:underline">{{ n.name }}</NuxtLink><template v-else>{{ n.name }}</template></td>
        <td class="text-ink-2 max-sm:hidden">{{ how(n) }}</td>
        <td class="whitespace-nowrap text-muted" :title="fullDate(n.lastSeenAt)">{{ timeAgo(n.lastSeenAt) }}</td>
      </tr>
    </tbody>
  </table>
</template>
