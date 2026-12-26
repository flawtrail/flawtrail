<script setup lang="ts">
import type { DashboardLayout } from "@flawtrail/core";

// The columns of the home page. The wide one takes the whole page when there
// is nothing beside it, and holds two widgets of half its width in a row. On a
// phone the narrow one follows it.
const props = defineProps<{ layout: DashboardLayout; data: HomeData; /** Show both columns, and what is empty. */ editing?: boolean }>();
const emit = defineEmits<{ note: [note: string] }>();
const columns = computed(() => (["main", "side"] as const).map((key) => ({ key, widgets: props.layout[key].filter((w) => props.editing || !nothingIn(w.id, props.data)) })).filter((c) => props.editing || c.widgets.length));
</script>

<template>
  <div class="grid min-w-0 gap-5 xl:gap-6" :class="columns.length > 1 && 'lg:grid-cols-[minmax(0,1fr)_minmax(304px,34%)]'">
    <component :is="c.key === 'side' ? 'aside' : 'div'" v-for="c in columns" :key="c.key" class="@container/column min-w-0" :data-column="c.key">
      <div :class="['grid gap-5 xl:gap-6', c.key === 'main' && '@[36rem]/column:grid-cols-2']">
        <div v-for="w in c.widgets" :key="w.id" :data-widget="w.id" :class="['@container/widget grid min-w-0 grid-cols-1 gap-5 empty:hidden xl:gap-6', c.key === 'main' && !w.half && '@[36rem]/column:col-span-2']">
          <slot :widget="w" :column="c.key"><HomeWidget :id="w.id" :data="data" @note="emit('note', $event)" /></slot>
        </div>
      </div>
      <slot v-if="!c.widgets.length" name="empty" :column="c.key" />
    </component>
  </div>
</template>
