<script setup lang="ts">
import { EmptyState } from "@flawtrail/ui";
// The findings that say this asset is affected, and that this person may see.
defineProps<{ asset: AssetDetail }>();
defineEmits<{ changed: [] }>();
</script>

<template>
  <EmptyState v-if="!asset.findings.length" icon="shield-alert" :title="$t('inventory.findings.none')" :description="$t('inventory.findings.noneHelp')" />
  <ul v-else class="sk-card divide-y divide-line">
    <li v-for="f in asset.findings" :key="f.link">
      <NuxtLink :to="`/findings/${f.id}`" class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm hover:bg-hover">
        <SeverityBadge :severity="f.severity" variant="square" />
        <span class="min-w-0 flex-1 basis-56"><span class="block font-medium text-ink [overflow-wrap:anywhere]">{{ f.title }}</span><span class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted"><RefTag v-if="f.ref" :value="f.ref" muted /><span>{{ f.engagement.title }}</span></span></span>
        <span v-if="f.serviceId" class="font-mono text-xs text-muted">{{ asset.services.filter((s) => s.id === f.serviceId).map((s) => `${s.port}/${s.transport}`)[0] }}</span>
        <RemediationBadge v-if="f.status" :status="f.status" /><FindingStateBadge v-else :state="f.state" />
      </NuxtLink>
    </li>
  </ul>
</template>
