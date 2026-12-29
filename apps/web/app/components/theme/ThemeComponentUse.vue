<script setup lang="ts">
// Which reports print a component of a theme, for whoever is about to rename or remove it.
const props = defineProps<{ theme: string; name: string }>();
const { data: use, status } = useLazyFetch(() => `/api/themes/${props.theme}/component-use`, { query: { name: () => props.name }, server: false });
const SHOWN = 5;
</script>

<template>
  <p v-if="status === 'pending'" class="flex items-center gap-2 text-sm text-muted"><Spinner :size="12" />{{ $t("themes.components.looking") }}</p>
  <p v-else-if="status === 'error'" class="text-sm text-muted">{{ $t("themes.components.useFailed") }}</p>
  <p v-else-if="use && !use.places" class="text-sm text-muted">{{ $t("themes.components.notUsed") }}</p>
  <div v-else-if="use">
    <p class="text-sm text-ink-2">{{ $t("themes.components.usedIn", { count: use.reports.length }) }}</p>
    <ul class="mt-2 divide-y divide-line rounded-sm border border-line text-sm">
      <li v-for="r in use.reports.slice(0, SHOWN)" :key="r.id" class="flex items-center gap-2 px-3 py-2">
        <NuxtLink :to="`/engagements/${r.id}/report`" target="_blank" class="min-w-0 flex-1 text-ink hover:underline [overflow-wrap:anywhere]">{{ r.code }} {{ r.title }}</NuxtLink>
        <span class="shrink-0 text-xs text-muted tabular-nums">{{ $t("library.components.places", { count: r.places }) }}</span>
      </li>
      <li v-if="use.reports.length > SHOWN" class="px-3 py-2 text-muted">{{ $t("app.common.more", { count: use.reports.length - SHOWN }) }}</li>
    </ul>
  </div>
</template>
