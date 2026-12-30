<script setup lang="ts">
import { Checkbox, Icon } from "@flawtrail/ui";
import type { PolicyPart } from "@flawtrail/core/inventory";

// What doesn't belong to one of the other tabs, and which customers have something of their own.
const { data, customer, link } = useInventorySettings();
const scans = usePolicyPart("scans");
const own = computed(() => data.value.customers.filter((c) => c.own.length));
const parts = (list: readonly PolicyPart[]) => list.map(partName).join(", ");
</script>

<template>
  <PolicySection part="scans" :title="$t('inventory.settings.scans.title')" :description="$t('inventory.settings.scans.help')">
    <Checkbox v-model="scans.offer" :label="$t('inventory.settings.scans.offer')" :help="$t('inventory.settings.scans.offerHelp')" />
    <Checkbox v-model="scans.ticked" :disabled="!scans.offer" :label="$t('inventory.settings.scans.ticked')" :help="$t('inventory.settings.scans.tickedHelp')" />
  </PolicySection>
  <SettingsSection v-if="!customer" :title="$t('inventory.settings.customers.title')" :description="$t('inventory.settings.customers.help')">
    <ul v-if="own.length" class="divide-y divide-line rounded-md border border-line">
      <li v-for="c in own" :key="c.id">
        <NuxtLink :to="link(c.id)" class="flex items-center gap-3 px-3.5 py-2.5 hover:bg-hover">
          <span class="min-w-0 flex-1"><span class="block text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ c.name }}</span><span class="block text-xs text-muted">{{ parts(c.own) }}</span></span>
          <Icon name="chevron-right" :size="15" class="shrink-0 text-faint" />
        </NuxtLink>
      </li>
    </ul>
    <p v-else class="text-sm text-muted">{{ $t("inventory.settings.customers.none") }}</p>
  </SettingsSection>
</template>
