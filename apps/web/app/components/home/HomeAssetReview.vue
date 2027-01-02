<script setup lang="ts">
// What agents, scans and plugins suggest for the inventory and somebody has to answer, by who suggests it.
const props = defineProps<{ data: WidgetOf<"assetReview"> }>();
const to = (customer: string, source?: string) => ({ path: "/inventory/review", query: { customer, source } });
const several = computed(() => !props.data.of);
</script>

<template>
  <HomeCard :title="$t('home.widgets.assetReview.label')" :about="data.total ? $t('inventory.review.waiting', { count: data.total }) : undefined" :to="data.of ? `/inventory/review?customer=${data.of}` : undefined">
    <ul v-if="data.items.length" class="border-t border-line">
      <li v-for="s in data.items" :key="`${s.whose.id} ${s.source}`" class="border-line not-first:border-t">
        <NuxtLink :to="to(s.whose.id, s.source)" class="flex items-baseline justify-between gap-3 px-5 py-3 hover:bg-hover focus-visible:bg-hover">
          <span class="min-w-0">
            <span class="block text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ s.name }}</span>
            <span class="flex flex-wrap gap-x-3 text-xs text-muted">
              <span v-for="k in s.kinds" :key="k.kind">{{ $t(`inventory.review.kinds.${k.kind}`) }}<template v-if="s.kinds.length > 1">{{ " " }}{{ formatNumber(k.count) }}</template></span>
              <span v-if="several">{{ s.whose.name || $t("inventory.side.own") }}</span>
            </span>
          </span>
          <span class="shrink-0 text-sm font-semibold tabular-nums text-ink">{{ formatNumber(s.count) }}</span>
        </NuxtLink>
      </li>
      <li v-if="data.more" class="border-t border-line px-5 py-3 text-sm text-muted">{{ $t("app.common.more", { count: data.more }) }}</li>
    </ul>
    <p v-else class="border-t border-line p-5 text-sm text-muted">{{ $t("home.assetReview.empty") }}</p>
  </HomeCard>
</template>
