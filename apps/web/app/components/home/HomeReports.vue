<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// The reports delivered last, of the engagements this person can open.
defineProps<{ data: WidgetOf<"reports"> }>();
</script>

<template>
  <HomeCard :title="$t('home.widgets.reports.label')">
    <ul v-if="data.length" class="border-t border-line">
      <li v-for="r in data" :key="r.id" class="border-line not-first:border-t">
        <NuxtLink :to="`/engagements/${r.engagement.id}/report`" class="flex items-center gap-3 px-5 py-3 hover:bg-hover focus-visible:bg-hover">
          <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-success-soft text-success"><Icon name="file-check-2" :size="18" /></span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-medium text-ink">{{ r.engagement.title }}</span>
            <span class="flex gap-x-3 text-xs text-muted"><span>{{ r.engagement.code }}</span><span>{{ $t("home.reports.version", { number: r.versionLabel || r.number }) }}</span></span>
          </span>
          <time class="shrink-0 text-xs text-muted" :datetime="r.createdAt" :title="fullDate(r.createdAt)">{{ timeAgo(r.createdAt) }}</time>
        </NuxtLink>
      </li>
    </ul>
    <p v-else class="border-t border-line p-5 text-sm text-muted">{{ $t("home.reports.empty") }}</p>
  </HomeCard>
</template>
