<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// A row in a menu at the side: the main one, and (small) the one in Settings.
// Rows stand 4px apart (gap-1), so that the chosen one and the one under the
// pointer don't melt together.
defineProps<{ item: { to: string; label: string; icon: string; count?: number; countLabel?: string; alert?: boolean }; active: boolean; small?: boolean }>();
</script>

<template>
  <NuxtLink
    :to="item.to"
    class="group flex min-h-8 items-center rounded-md transition-colors max-lg:min-h-10"
    :class="[
      small ? 'gap-[11px] px-2.5 text-sm' : 'gap-3 px-3 text-[0.84375rem] tracking-[-0.01em]',
      active ? 'bg-active font-[550] text-accent' : 'font-[450] text-ink-2 hover:bg-hover/60 hover:text-ink',
    ]"
    :aria-current="active ? 'page' : undefined"
  >
    <Icon :name="item.icon" :size="small ? 15 : 17" :class="active ? 'text-accent' : 'text-muted group-hover:text-ink-2'" />
    <span class="flex-1 truncate">{{ item.label }}</span>
    <span
      v-if="item.count"
      :title="item.countLabel"
      :class="['min-w-5 rounded-full px-1.5 text-center text-2xs font-semibold leading-5 tabular-nums', item.alert ? 'bg-danger text-white dark:text-[#0e1316]' : active ? 'bg-accent text-accent-ink' : 'bg-sunken text-muted']"
    >{{ item.count }}<span v-if="item.countLabel" class="sr-only">{{ ` ${item.countLabel}` }}</span></span>
  </NuxtLink>
</template>
