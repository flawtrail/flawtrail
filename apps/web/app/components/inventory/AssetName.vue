<script setup lang="ts">
import type { AssetType } from "@flawtrail/core/inventory";
import { Icon } from "@flawtrail/ui";
import { NuxtLink } from "#components";

// An asset in one line: its address or name, and what else it is called.
const props = defineProps<{ asset: { type: AssetType; key: string; name?: string; hostname?: string }; to?: string }>();
const isText = computed(() => props.asset.type === "application" || props.asset.type === "device");
const main = computed(() => (isText.value ? props.asset.name || props.asset.key : props.asset.key));
const beside = computed(() => [props.asset.hostname, props.asset.name].find((n) => n && n.toLowerCase() !== main.value.toLowerCase()) ?? "");
</script>

<template>
  <span class="inline-flex min-w-0 items-start gap-2 text-left">
    <span class="flex h-5 shrink-0 items-center"><Icon :name="ASSET_ICONS[asset.type]" :size="15" class="text-muted" /></span>
    <!-- What doesn't fit beside the address stands below it, and isn't broken in two. -->
    <span class="flex min-w-0 flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
      <component :is="to ? NuxtLink : 'span'" :to="to" :class="['text-ink', to && 'hover:underline', isText ? 'text-sm font-medium' : 'font-mono text-[0.8125rem] leading-5 font-medium']"><TechText :text="main" /></component>
      <span v-if="beside" class="min-w-0 text-sm text-muted"><TechText :text="beside" /></span>
    </span>
  </span>
</template>
