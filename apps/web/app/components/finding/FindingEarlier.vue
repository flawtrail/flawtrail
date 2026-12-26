<script setup lang="ts">
import { LANGUAGE_NAMES, type Language } from "@flawtrail/core";
import type { SimilarFinding } from "~/utils/finding-types";

// Findings of earlier engagements about the same thing: where it was, and how it
// ended. A problem that was fixed on the same system and is here again says so.
defineProps<{ items: SimilarFinding[] }>();
defineSlots<{ default(props: { item: SimilarFinding }): unknown }>();

const day = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" });
const where = (f: SimilarFinding) => [f.ref, f.system?.name ?? f.engagement.title, f.customer, f.language && LANGUAGE_NAMES[f.language as Language]].filter(Boolean).join(", ");
const back = (f: SimilarFinding) => f.sameSystem && !!f.fixedAt;
function ended(f: SimilarFinding) {
  if (f.fixedAt) return back(f) ? `Fixed ${day(f.fixedAt)}, and here again` : `Fixed ${day(f.fixedAt)}`;
  if (f.status === "risk_accepted") return "The risk was accepted";
  return f.status ? `Open since ${day(f.date)}` : "Not delivered yet";
}
</script>

<template>
  <ul class="divide-y divide-line">
    <li v-for="f in items" :key="f.id" class="flex items-start gap-2.5 py-2.5 first:pt-0 last:pb-0">
      <SeverityBadge :severity="f.severity" variant="square" class="mt-0.5" />
      <div class="min-w-0 flex-1">
        <!-- In a tab of its own: whoever reads it is in the middle of writing. -->
        <NuxtLink :to="`/engagements/${f.engagement.id}/findings/${f.id}`" target="_blank" class="text-sm text-ink-2 [overflow-wrap:anywhere] hover:text-ink hover:underline">{{ f.title }}</NuxtLink>
        <p class="text-xs text-muted [overflow-wrap:anywhere]">{{ where(f) }}</p>
        <div class="mt-1 flex min-h-6 flex-wrap items-center justify-between gap-x-2">
          <p :class="['flex items-center gap-1 text-xs', back(f) ? 'font-medium text-warning' : 'text-muted']"><Icon v-if="back(f)" name="rotate-ccw" :size="12" class="shrink-0" />{{ ended(f) }}</p>
          <slot :item="f" />
        </div>
      </div>
    </li>
  </ul>
</template>
