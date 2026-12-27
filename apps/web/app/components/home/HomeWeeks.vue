<script setup lang="ts">
// Which engagements run in the coming weeks, each with its testing window.
const props = defineProps<{ data: WidgetOf<"weeks"> }>();
const DAY = 86_400_000;
const from = computed(() => Date.parse(props.data.from));
const length = computed(() => props.data.weeks * 7 * DAY);
const at = (time: number) => Math.min(100, Math.max(0, ((time - from.value) / length.value) * 100));
const weeks = computed(() => Array.from({ length: props.data.weeks }, (_, i) => formatDate(new Date(from.value + i * 7 * DAY).toISOString().slice(0, 10))));
const today = computed(() => at(clock().now));
const items = computed(() =>
  props.data.items.map((e) => {
    const left = at(Date.parse(e.start));
    return { ...e, left, width: at(Date.parse(e.end) + DAY) - left, dates: formatDates(e.start, e.end) };
  }),
);
const LOOK: Record<string, string> = { planned: "border border-accent bg-accent-soft", active: "bg-accent", reporting: "bg-info" };
const lines = computed(() => ({ background: `linear-gradient(to right, var(--sk-line) 1px, transparent 1px) 0 0 / ${100 / props.data.weeks}% 100%` }));
</script>

<template>
  <HomeCard :title="$t('home.widgets.weeks.label')" to="/engagements">
    <template v-if="items.length">
      <div class="px-5 text-2xs text-muted" aria-hidden="true">
        <div class="grid pb-2" :style="{ gridTemplateColumns: `repeat(${data.weeks}, minmax(0, 1fr))` }"><span v-for="w in weeks" :key="w" class="truncate">{{ w }}</span></div>
      </div>
      <ul class="border-t border-line">
        <li v-for="e in items" :key="e.id" class="border-line not-first:border-t">
          <NuxtLink :to="`/engagements/${e.id}`" class="block px-5 py-3 hover:bg-hover focus-visible:bg-hover">
            <span class="flex items-center gap-3">
              <span class="min-w-0 truncate text-sm font-medium text-ink">{{ e.title }}</span>
              <span class="ml-auto shrink-0"><EngagementStatusBadge :status="e.status" size="xs" /></span>
            </span>
            <span class="flex gap-x-3 text-xs text-muted"><span>{{ e.code }}</span><span>{{ e.dates }}</span></span>
            <span class="relative mt-2 block h-5" :style="lines">
              <span :class="['absolute top-1.5 h-2 min-w-1 rounded-full', LOOK[e.status]]" :style="{ left: `${e.left}%`, width: `${e.width}%` }" />
              <span class="absolute inset-y-0 w-0.5 bg-ink" :style="{ left: `${today}%` }" :title="$t('home.weeks.todayShort')" />
            </span>
          </NuxtLink>
        </li>
      </ul>
      <p class="border-t border-line px-5 py-3 text-xs text-muted">{{ $t("home.weeks.today") }}<template v-if="data.more">{{ " " }}{{ $t("home.weeks.more", { count: data.more }) }}</template></p>
    </template>
    <p v-else class="border-t border-line p-5 text-sm text-muted">{{ $t("home.weeks.empty", { count: data.weeks }) }}</p>
  </HomeCard>
</template>
