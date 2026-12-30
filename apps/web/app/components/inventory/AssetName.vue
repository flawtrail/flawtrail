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
  <span class="inline-flex min-w-0 items-center gap-2 text-left">
    <Icon :name="ASSET_ICONS[asset.type]" :size="15" class="shrink-0 text-muted" />
    <span class="min-w-0 [overflow-wrap:anywhere]">
      <component :is="to ? NuxtLink : 'span'" :to="to" :class="['text-ink', to && 'hover:underline', isText ? 'text-sm font-medium' : 'font-mono text-[0.8125rem] font-medium']">{{ main }}</component>
      <span v-if="beside" class="ml-2 text-sm text-muted">{{ beside }}</span>
    </span>
  </span>
</template>
