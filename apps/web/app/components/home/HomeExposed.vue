<script setup lang="ts">
import type { Exposure } from "@flawtrail/core/inventory";
import { Icon } from "@flawtrail/ui";
import { NuxtLink } from "#components";

// From where the addresses and hosts can be reached. With one inventory each number opens its list, and what is new stands
// below. With more of them it is a line for each, those with something new first.
const props = defineProps<{ data: WidgetOf<"exposed"> }>();
const list = (more: ListQuery) => listPath({ customer: props.data.of ?? undefined, ...more });
const levels = computed(() => (["exposed", "restricted", "internal", "unknown"] as const satisfies Exposure[]).filter((level) => level !== "restricted" || props.data.counts.restricted).map((level) => ({ level, count: props.data.counts[level] })));
const any = computed(() => levels.value.some((l) => l.count));
const SHOWN = 5;
</script>

<template>
  <HomeCard :title="$t('home.widgets.exposed.label')" :to="data.of ? list({ exposure: 'exposed' }) : '/inventory'" :link="data.of ? undefined : $t('inventory.title')">
    <template v-if="any">
      <ul :class="['grid gap-x-6 px-3.5 pb-3', levels.length > 3 ? '@[34rem]/widget:grid-cols-2 @[56rem]/widget:grid-cols-4' : '@[42rem]/widget:grid-cols-3']">
        <li v-for="l in levels" :key="l.level">
          <component :is="data.of ? NuxtLink : 'span'" :to="data.of ? list({ exposure: l.level }) : undefined" :class="['flex min-h-8 items-center justify-between gap-3 rounded-md px-1.5 text-sm', data.of && 'hover:bg-hover']">
            <ExposureLabel :exposure="l.level" /><span class="font-semibold tabular-nums text-ink">{{ formatNumber(l.count) }}</span>
          </component>
        </li>
      </ul>
      <p class="border-t border-line px-5 py-3 text-sm text-muted">{{ data.found ? $t("home.exposed.found", { count: data.found, days: data.days }) : $t("home.exposed.noneFound", { count: data.days }) }}</p>
      <ul v-if="data.of && data.items.length" class="border-t border-line">
        <HomeAsset v-for="a in data.items" :key="a.id" :asset="a" :at="a.at" :to="`/inventory/${a.id}`" />
      </ul>
      <ul v-else-if="data.each.length" class="border-t border-line">
        <li v-for="w in data.each.slice(0, SHOWN)" :key="w.id" class="border-line not-first:border-t">
          <NuxtLink :to="list({ customer: w.id, exposure: 'exposed' })" class="flex items-baseline justify-between gap-3 px-5 py-3 text-sm hover:bg-hover focus-visible:bg-hover">
            <span class="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{{ w.name || $t("inventory.side.own") }}</span>
            <span class="flex shrink-0 items-baseline gap-3"><span v-if="w.found" class="text-xs text-muted">{{ $t("home.exposed.new", { count: w.found }) }}</span><span class="font-semibold tabular-nums text-ink">{{ formatNumber(w.exposed) }}</span></span>
          </NuxtLink>
        </li>
        <li v-if="data.each.length > SHOWN" class="border-t border-line px-5 py-3 text-sm text-muted">{{ $t("app.common.more", { count: data.each.length - SHOWN }) }}</li>
      </ul>
      <div v-if="data.ownerless" class="border-t border-line p-3">
        <NuxtLink :to="list({ exposure: 'exposed', owner: 'none' })" class="flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2.5 text-sm font-medium text-warning hover:underline"><Icon name="user-round" :size="16" />{{ $t("home.exposed.ownerless", { count: data.ownerless }) }}<Icon class="ml-auto" name="chevron-right" :size="15" /></NuxtLink>
      </div>
    </template>
    <p v-else class="border-t border-line p-5 text-sm text-muted">{{ $t("home.exposed.empty") }}</p>
  </HomeCard>
</template>
