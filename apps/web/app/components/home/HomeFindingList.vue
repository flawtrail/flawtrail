<script setup lang="ts">
import type { InternalApi } from "nitropack/types";

// A short list of findings for a queue on Home: severity, reference, title,
// and the one detail that matters for that queue on the right. It looks at its
// own width, because a widget can be narrow on a wide screen.

type Finding = InternalApi["/api/findings"]["get"]["items"][number];

withDefaults(
  defineProps<{
    items: Finding[];
    /** What the right-hand column shows. */
    meta?: "due" | "updated" | "released" | "risk" | "state" | "status";
    showSystem?: boolean;
  }>(),
  { meta: "updated", showSystem: true },
);
</script>

<template>
  <ul class="@container divide-y divide-line overflow-hidden rounded-b-[inherit] border-t border-line">
    <li v-for="f in items" :key="f.id">
      <NuxtLink
        :to="`/findings/${f.id}`"
        class="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-4 py-3.5 hover:bg-hover focus-visible:bg-hover sm:gap-x-3 sm:px-5"
      >
        <span class="contents @md:block @md:min-w-0 @md:grow @md:basis-52">
          <span class="block w-full text-base font-[550] tracking-tight text-ink [overflow-wrap:anywhere]">{{ f.title }}</span>
          <span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted @md:mt-1">
            <SeverityBadge :severity="f.severity" />
            <RefTag v-if="f.fullRef || f.ref" :value="f.fullRef ?? f.ref" muted />
            <span v-if="showSystem && f.system">{{ f.system.key }}</span>
          </span>
        </span>
        <span class="ml-auto flex shrink-0 items-center gap-3">
          <DueDate v-if="meta === 'due'" :due-at="f.dueAt" :status="f.status" />
          <span v-else-if="meta === 'released' && f.releasedAt" class="text-xs whitespace-nowrap text-muted">{{ timeAgo(f.releasedAt) }}</span>
          <span v-else-if="meta === 'risk' && f.riskUntil" :class="['text-xs whitespace-nowrap', daysFrom(f.riskUntil) <= 14 ? 'font-medium text-warning' : 'text-muted']">
            {{ $t("home.risks.ends", { date: formatDate(f.riskUntil, { day: "numeric", month: "short" }) }) }}
          </span>
          <FindingStateBadge v-else-if="meta === 'state'" :state="f.state" size="xs" />
          <RemediationBadge v-else-if="meta === 'status' && f.status" :status="f.status" />
          <FindingStateBadge v-else-if="meta === 'status'" :state="f.state" size="xs" />
          <span v-else class="text-xs whitespace-nowrap text-muted">{{ timeAgo(f.updatedAt) }}</span>
        </span>
      </NuxtLink>
    </li>
  </ul>
</template>
