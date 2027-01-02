<script setup lang="ts">
import { EmptyState, LoadingText, Tag } from "@flawtrail/ui";

// The tags in this part of the inventory. A press shows what has it.
const props = defineProps<{ query: ListQuery; /** Customer and place. */ within: Record<string, unknown>; tab: ListTab }>();
const { data, error, refresh } = canFail(await useFetch("/api/inventory/facets", { query: computed(() => ({ ...props.within, of: "tag", most: 1000 })) }));
const to = (tag: string) => listPath({ ...without(props.query, ...FILTERS, "page", "view"), tab: props.tab, tag: inFilter([tag]) });
</script>

<template>
  <LoadFailed v-if="error" :title="$t('inventory.list.failed')" :again="refresh" />
  <LoadingText v-else-if="!data">{{ $t("app.filter.loading") }}</LoadingText>
  <EmptyState v-else-if="!data.items.length" icon="tags" :title="$t('inventory.tags.none')" :description="$t('inventory.tags.noneHelp')" />
  <template v-else>
    <table class="sk-table sk-directory table-fixed [--sk-row-height:2.75rem]" :aria-label="$t('inventory.list.tabs.tags')">
      <thead>
        <tr>
          <th>{{ $t("inventory.tags.tag") }}</th>
          <th class="w-28 text-right">{{ $t("inventory.tags.assets") }}</th>
          <th class="w-48 text-right max-sm:hidden">{{ $t("inventory.tags.inherited") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="t in data.items" :key="t.value" :data-href="to(t.value)" @click="navigateTo(to(t.value))">
          <td class="max-w-0"><NuxtLink :to="to(t.value)" class="inline-flex max-w-full" @click.stop><Tag class="truncate px-2 py-0.5 !text-[0.8125rem] !text-ink-2">{{ t.label }}</Tag></NuxtLink></td>
          <td class="text-right tabular-nums text-ink-2">{{ formatNumber(t.count) }}</td>
          <td class="text-right tabular-nums text-muted max-sm:hidden">{{ t.count - (t.own ?? 0) ? formatNumber(t.count - (t.own ?? 0)) : "" }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="data.more" class="pt-3 text-sm text-muted">{{ $t("inventory.tags.more", { count: data.items.length }) }}</p>
  </template>
</template>
