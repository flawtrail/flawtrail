<script setup lang="ts">
// A line of the triage list and the inbox: what it is called, a few facts below
// it, and a box to select several. All of the line opens it, and so does the
// keyboard: its title is a button that covers the line. On a small screen nothing is
// open beside the list, so no line looks as if it were.
defineProps<{ id: string; title: string; current: boolean; /** Several can be selected. */ tickable?: boolean; ticked?: boolean }>();
const emit = defineEmits<{ open: []; reach: []; tick: [on: boolean] }>();
</script>

<template>
  <li :data-queue="id" :data-current="current || undefined" class="relative flex gap-3 border-b border-line px-4 py-3 hover:bg-hover lg:data-current:bg-active">
    <span v-if="current" class="absolute inset-y-0 left-0 hidden w-0.5 bg-accent lg:block" aria-hidden="true" />
    <div v-if="tickable" class="relative z-1 pt-0.5">
      <Checkbox :model-value="ticked" :aria-label="$t('app.common.selectThis', { name: title })" @update:model-value="(v: boolean) => emit('tick', v)" />
    </div>
    <div class="min-w-0 flex-1">
      <button
        type="button"
        :aria-current="current || undefined"
        class="block w-full text-left text-sm leading-snug text-ink outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--sk-focus)"
        @click="emit('open')"
        @focus="emit('reach')"
      >
        <span class="line-clamp-2 [overflow-wrap:anywhere]">{{ title }}</span>
      </button>
      <slot />
    </div>
  </li>
</template>
