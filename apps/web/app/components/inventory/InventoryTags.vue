<script setup lang="ts">
import { EmptyState, Tag } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// The tags in this part of the inventory. A press shows what has it.
const props = defineProps<{ query: ListQuery; facets: InternalApi["/api/inventory/facets"]["get"] | null; tab: ListTab }>();
const to = (tag: string) => listPath({ ...without(props.query, ...FILTERS, "page", "view"), tab: props.tab, tag: inFilter([tag]) });
</script>

<template>
  <EmptyState v-if="facets && !facets.tags.length" icon="tags" :title="$t('inventory.tags.none')" :description="$t('inventory.tags.noneHelp')" />
  <table v-else-if="facets" class="sk-table sk-directory table-fixed [--sk-row-height:2.75rem]" :aria-label="$t('inventory.list.tabs.tags')">
    <thead>
      <tr>
        <th>{{ $t("inventory.tags.tag") }}</th>
        <th class="w-28 text-right">{{ $t("inventory.tags.assets") }}</th>
        <th class="w-48 text-right max-sm:hidden">{{ $t("inventory.tags.inherited") }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="t in facets.tags" :key="t.tag" :data-href="to(t.tag)" @click="navigateTo(to(t.tag))">
        <td class="max-w-0"><NuxtLink :to="to(t.tag)" class="inline-flex max-w-full" @click.stop><Tag class="truncate px-2 py-0.5 !text-[0.8125rem] !text-ink-2">{{ t.tag }}</Tag></NuxtLink></td>
        <td class="text-right tabular-nums text-ink-2">{{ formatNumber(t.count) }}</td>
        <td class="text-right tabular-nums text-muted max-sm:hidden">{{ t.count - t.own ? formatNumber(t.count - t.own) : "" }}</td>
      </tr>
    </tbody>
  </table>
</template>
