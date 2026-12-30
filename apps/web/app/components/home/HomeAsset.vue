<script setup lang="ts">
import type { AssetType } from "@flawtrail/core/inventory";

// An asset in a widget of the inventory, one line of a list: which one it is, when, what the widget says about it, and for
// whoever sees more than one inventory also whose it is.
defineProps<{ asset: { type: AssetType; key: string; name: string; hostname: string; whose: { name: string } | null }; to: string; at?: string }>();
</script>

<template>
  <li class="border-line not-first:border-t">
    <NuxtLink :to="to" class="block px-5 py-3 hover:bg-hover focus-visible:bg-hover">
      <span class="flex items-start justify-between gap-3">
        <AssetName :asset="{ ...asset, hostname: hostOf(asset) }" />
        <time v-if="at" class="shrink-0 pt-0.5 text-xs text-muted" :datetime="at" :title="fullDate(at)">{{ timeAgo(at) }}</time>
      </span>
      <span class="mt-0.5 block pl-[1.4375rem]">
        <slot />
        <span class="flex flex-wrap gap-x-3 text-xs text-muted"><slot name="more" /><span v-if="asset.whose">{{ asset.whose.name || $t("inventory.side.own") }}</span></span>
      </span>
    </NuxtLink>
  </li>
</template>
