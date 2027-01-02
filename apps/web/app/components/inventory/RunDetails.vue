<script setup lang="ts">
import { LoadingText, Tag, TextButton } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// What one run of a source did: the assets that it added or changed, and why something waits or was left out.
const props = defineProps<{ run: RunOnPage }>();
type Details = InternalApi["/api/inventory/runs/:id"]["get"];
const page = ref(1);
const { data, error, refresh } = canFail(useFetch<Details>(() => `/api/inventory/runs/${props.run.id}`, { query: { page }, lazy: true, server: false }));
// While it runs there is more each time.
watch(() => [props.run.done, props.run.state], () => void refresh());
const problems = computed(() => data.value?.problems ?? []);
const SHOWN = 20;
const every = ref(false);
</script>

<template>
  <LoadFailed v-if="error" :title="$t('inventory.sources.run.failedLoad')" :again="refresh" compact />
  <LoadingText v-else-if="!data">{{ $t("app.filter.loading") }}</LoadingText>
  <div v-else class="flex flex-col gap-4 text-sm">
    <p v-if="run.error" class="text-danger [overflow-wrap:anywhere]">{{ run.error }}</p>
    <p v-if="run.state === 'stopped'" class="text-ink-2">{{ $t("inventory.sources.run.stoppedHelp") }}</p>
    <section v-if="problems.length">
      <h4 class="font-medium text-ink">{{ $t("inventory.sources.run.problems", { count: problems.length }) }}</h4>
      <ul class="mt-1.5 divide-y divide-line rounded-md border border-line bg-panel">
        <li v-for="(p, i) in every ? problems : problems.slice(0, SHOWN)" :key="i" class="px-3 py-2">
          <p class="flex flex-wrap items-baseline justify-between gap-x-4">
            <NuxtLink v-if="p.asset" :to="`/inventory/${p.asset.id}`" class="min-w-0 font-mono text-[0.8125rem] font-medium text-ink [overflow-wrap:anywhere] hover:underline">{{ p.what }}</NuxtLink>
            <span v-else class="min-w-0 font-mono text-[0.8125rem] font-medium text-ink [overflow-wrap:anywhere]">{{ p.what }}</span>
            <span class="text-xs text-muted">{{ $t(`inventory.sources.run.result.${p.result === "review" || p.result === "rejected" ? p.result : "other"}`) }}</span>
          </p>
          <p v-for="(w, n) in p.why" :key="n" class="mt-0.5 text-muted [overflow-wrap:anywhere]">{{ w }}</p>
        </li>
      </ul>
      <TextButton v-if="!every && problems.length > SHOWN" class="mt-1.5" @click="every = true">{{ $t("app.common.more", { count: problems.length - SHOWN }) }}</TextButton>
    </section>
    <section>
      <h4 class="font-medium text-ink">{{ data.total ? $t("inventory.sources.run.assets", { count: data.total }) : $t("inventory.sources.run.noAssets") }}</h4>
      <ul v-if="data.assets.length" class="mt-1.5 divide-y divide-line rounded-md border border-line bg-panel">
        <li v-for="a in data.assets" :key="a.id" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
          <AssetName :asset="a" :to="`/inventory/${a.id}`" />
          <span class="flex items-center gap-2 text-xs text-muted"><Tag v-if="a.isNew">{{ $t("inventory.sources.run.isNew") }}</Tag><NuxtLink v-if="a.changes" :to="`/inventory/${a.id}?tab=history`" class="hover:text-ink hover:underline">{{ $t("inventory.sources.run.changes", { count: a.changes }) }}</NuxtLink></span>
        </li>
      </ul>
      <InventoryPager :page="page" :per="data.per" :total="data.total" @change="(p) => (page = p)" />
    </section>
  </div>
</template>
