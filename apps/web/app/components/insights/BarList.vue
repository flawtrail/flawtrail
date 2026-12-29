<script setup lang="ts">
import { NuxtLink } from "#components";

// Ranked horizontal bars for one series: name, bar, value at the tip. The
// names and values are printed, so the list is its own table view; the
// tooltip adds the row's detail or its share of the total.

const props = withDefaults(
  defineProps<{
    items: { name: string; count: number; to?: string; code?: string; detail?: string }[];
    unit?: string;
    units?: string;
    empty?: string;
    color?: string;
    nameWidth?: string;
  }>(),
  { unit: "finding", empty: "No data yet.", color: "var(--sk-accent)", nameWidth: "10rem" },
);
const max = computed(() => Math.max(1, ...props.items.map((i) => i.count)));
const total = computed(() => props.items.reduce((s, i) => s + i.count, 0));
const share = (n: number) => (total.value ? Math.round((n / total.value) * 100) : 0);
</script>

<template>
  <ul v-if="items.some((i) => i.count > 0)" class="-mx-1 flex flex-col gap-0.5">
    <li v-for="i in items" :key="i.name + (i.code ?? '')">
      <Tooltip :content="i.detail ?? `${plural(i.count, unit, units)}, ${share(i.count)} % of ${total}`" placement="top">
        <component
          :is="i.to ? NuxtLink : 'div'"
          :to="i.to"
          tabindex="0"
          :role="i.to ? undefined : 'group'"
          :aria-label="i.to ? undefined : `${i.name}: ${i.count}`"
          class="grid items-center gap-3 rounded-xs py-2 hover:bg-hover"
          :style="{ gridTemplateColumns: `minmax(0,min(${nameWidth},62%)) 1fr` }"
        >
          <span class="flex min-w-0 items-baseline gap-2 pl-1 text-sm text-ink-2">
            <span v-if="i.code" class="shrink-0 font-mono text-[0.75rem] font-medium text-ink-2">{{ i.code }}</span>
            <span class="truncate">{{ i.name }}</span>
          </span>
          <span class="flex min-w-0 items-center gap-2 pr-1">
            <span v-if="i.count > 0" class="h-2.5 shrink-0 rounded-full" :style="{ background: color, width: `calc((100% - 2.5rem) * ${i.count / max})`, minWidth: '3px' }" />
            <span class="text-xs tabular-nums text-ink-2">{{ i.count.toLocaleString("en-GB") }}</span>
          </span>
        </component>
      </Tooltip>
    </li>
  </ul>
  <p v-else class="py-2 text-sm text-muted">{{ empty }}</p>
</template>
