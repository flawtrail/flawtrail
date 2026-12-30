<script setup lang="ts">
import { Icon, Spinner } from "@flawtrail/ui";

// Networks inside each other. What is in one is loaded when it is opened, and of many only the first are shown: a /16 has
// sixteen steps under it, and each of those sixteen more.

const props = defineProps<{ space: string; nodes: NetNode[]; depth: number }>();
const { customer, children, opened, toggle, chosen } = useInventory();

const isChosen = (net: string) => !chosen.value.view && chosen.value.space === props.space && chosen.value.net === net;
const isOpen = (net: string) => opened.value.has(`${props.space} ${net}`);
const under = (net: string) => children.value[`${props.space} ${net}`] ?? [];
const to = (net: string) => listPath({ customer: customer.value ?? undefined, space: props.space, net });

const busy = ref("");
async function flip(net: string) {
  busy.value = net;
  await toggle(props.space, net).catch(() => null);
  busy.value = "";
}

const FEW = props.depth ? 4 : 12;
const everything = ref(false);
const shown = computed(() => {
  // One more takes no more room than saying that there is one.
  if (everything.value || props.nodes.length <= FEW + 1) return props.nodes;
  const net = chosen.value.space === props.space ? chosen.value.net : undefined;
  return props.nodes.filter((n, i) => i < FEW || isOpen(n.net) || (net && isIn(net, n.net)));
});
/** With what opens it, 1.75rem wide, their text begins where that of the other rows does (InventorySideRow). */
const indent = computed(() => `${0.8125 + props.depth * 0.875}rem`);
</script>

<template>
  <ul>
    <li v-for="n in shown" :key="n.net" class="relative">
      <!-- The line down from the network they are in. -->
      <span v-if="depth" class="absolute inset-y-0 w-px bg-line" :style="{ left: indent }" aria-hidden="true" />
      <div :class="['relative flex min-h-8 items-center max-md:min-h-11', isChosen(n.net) ? 'bg-active before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent' : 'hover:bg-hover/60']" :style="{ paddingLeft: indent }">
        <button v-if="n.opens" type="button" class="grid size-7 shrink-0 place-items-center rounded-sm text-muted hover:text-ink max-md:-ml-3 max-md:size-10" :aria-expanded="isOpen(n.net)" :aria-label="$t(isOpen(n.net) ? 'inventory.side.closeNetwork' : 'inventory.side.openNetwork', { net: n.net })" @click="flip(n.net)">
          <Spinner v-if="busy === n.net" :size="12" />
          <Icon v-else name="chevron-right" :size="14" :class="['transition-transform', isOpen(n.net) && 'rotate-90']" />
        </button>
        <span v-else class="w-7 shrink-0" />
        <NuxtLink :to="to(n.net)" :aria-current="isChosen(n.net) ? 'page' : undefined" :title="[n.net, n.name, $t('inventory.side.known', { count: n.count })].filter(Boolean).join('\n')" class="flex min-w-0 flex-1 items-center gap-2 self-stretch py-1 pr-4 -outline-offset-2">
          <span class="min-w-0 flex-1">
            <span :class="['block truncate font-mono text-[0.78125rem]', isChosen(n.net) ? 'font-medium text-ink' : 'text-ink-2']">{{ n.net }}</span>
            <span v-if="n.name" class="block truncate text-xs text-muted">{{ n.name }}</span>
          </span>
          <span :class="['shrink-0 text-xs tabular-nums', isChosen(n.net) ? 'text-ink-2' : 'text-muted']">{{ formatNumber(n.count) }}</span>
        </NuxtLink>
      </div>
      <InventoryBranch v-if="isOpen(n.net) && under(n.net).length" :space="space" :nodes="under(n.net)" :depth="depth + 1" />
    </li>
    <li v-if="shown.length < nodes.length" class="relative">
      <span v-if="depth" class="absolute inset-y-0 w-px bg-line" :style="{ left: indent }" aria-hidden="true" />
      <button type="button" class="min-h-8 pr-4 text-left text-muted hover:text-ink max-md:min-h-11" :style="{ paddingLeft: `calc(${indent} + 1.75rem)` }" @click="everything = true">{{ $t("inventory.side.moreSubnets", { count: nodes.length - shown.length }) }}</button>
    </li>
  </ul>
</template>
