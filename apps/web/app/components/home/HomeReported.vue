<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// Something that was reported and that a person has to look at: in triage or in
// the shared inbox. Who sent it is as plain as how serious they say it is.
export interface Reported {
  id: string;
  title: string;
  severity: string;
  icon: string;
  /** The agent, the scan or the person. */
  from: string;
  /** Where it waits. */
  place?: string;
  createdAt: string;
  to: string;
}
defineProps<{ items: Reported[]; more?: number; empty: string }>();
</script>

<template>
  <ul v-if="items.length" class="border-t border-line">
    <li v-for="i in items" :key="i.id" class="border-line not-first:border-t">
      <NuxtLink :to="i.to" class="flex items-center gap-3 px-4 py-3.5 hover:bg-hover focus-visible:bg-hover sm:px-5">
        <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon :name="i.icon" :size="18" /></span>
        <span class="min-w-0 flex-1">
          <span class="block text-base font-[550] tracking-tight text-ink [overflow-wrap:anywhere]">{{ i.title }}</span>
          <span class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
            <span v-if="i.from" class="font-medium text-ink-2">{{ i.from }}</span>
            <span v-if="i.place">{{ i.place }}</span>
            <time :datetime="i.createdAt" :title="fullDate(i.createdAt)">{{ timeAgo(i.createdAt) }}</time>
          </span>
        </span>
        <SeverityBadge :severity="i.severity" />
      </NuxtLink>
    </li>
    <li v-if="more" class="border-t border-line px-5 py-3 text-sm text-muted">{{ $t("app.common.more", { count: more }) }}</li>
  </ul>
  <p v-else class="border-t border-line p-5 text-sm text-muted">{{ empty }}</p>
</template>
