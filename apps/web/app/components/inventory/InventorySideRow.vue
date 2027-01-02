<script setup lang="ts">
// A row beside the list. The chosen one has a mark at its edge. Its text begins under that of the heading: after an icon.
// What else can be done with it (`more`) is where its number is, once somebody is on the row. Where there is no pointer it
// is always there, beside the number.
defineProps<{ to: string; active: boolean; label: string; hint?: string; icon?: string; mono?: boolean; under?: boolean; count?: number; /** Say it also when there are none. */ zero?: boolean }>();
defineSlots<{ more?: () => unknown }>();
</script>

<template>
  <div class="group/row relative">
    <NuxtLink
      :to="to"
      :aria-current="active ? 'page' : undefined"
      :class="['relative flex min-h-8 items-center gap-2.5 py-1 pr-4 transition-colors -outline-offset-2 max-md:min-h-11', icon ? 'pl-4' : under ? 'pl-[3.4375rem]' : 'pl-[2.5625rem]', $slots.more && '[@media(hover:none)]:pr-12', active ? 'bg-active font-medium text-ink before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent' : 'text-ink-2 hover:bg-hover/60 hover:text-ink']"
    >
      <Icon v-if="icon" :name="icon" :size="15" :class="active ? 'text-accent' : 'text-muted'" />
      <span :class="['min-w-0 flex-1 truncate', mono && 'font-mono text-[0.78125rem]']" :title="label">{{ label }}<span v-if="hint" class="ml-2 font-sans text-xs font-normal text-muted">{{ hint }}</span></span>
      <span v-if="count || zero" :class="['shrink-0 text-xs font-normal tabular-nums', active ? 'text-ink-2' : 'text-muted', $slots.more && '[@media(hover:hover)]:group-has-focus-visible/row:opacity-0 [@media(hover:hover)]:group-hover/row:opacity-0 [@media(hover:hover)]:group-has-data-[state=open]/row:opacity-0']">{{ formatNumber(count ?? 0) }}</span>
    </NuxtLink>
    <span v-if="$slots.more" class="absolute inset-y-0 right-2 flex items-center [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-has-focus-visible/row:opacity-100 [@media(hover:hover)]:group-hover/row:opacity-100 [@media(hover:hover)]:group-has-data-[state=open]/row:opacity-100"><slot name="more" /></span>
  </div>
</template>
