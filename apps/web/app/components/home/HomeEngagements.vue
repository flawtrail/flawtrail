<script setup lang="ts">
import { EmptyState, Icon } from "@flawtrail/ui";

// The open engagements somebody is on; for leads who are on none, everybody's.
defineProps<{ data: WidgetOf<"engagements"> }>();
const id = useId();

function testWindow(e: { startDate: string | null; endDate: string | null }) {
  if (!e.startDate && !e.endDate) return $t("home.engagements.notScheduled");
  return e.startDate && e.endDate ? formatDates(e.startDate, e.endDate) : `${e.startDate ? formatDate(e.startDate) : "?"} – ${e.endDate ? formatDate(e.endDate) : "?"}`;
}
</script>

<template>
  <section class="sk-card overflow-hidden" :aria-labelledby="id">
    <div class="flex items-center justify-between gap-2 px-4 py-4 sm:px-5">
      <h2 :id="id" class="sk-card-title">{{ data.everyone ? $t("home.engagements.open") : $t("home.widgets.engagements.label") }}</h2>
      <NuxtLink to="/engagements" class="sk-action">{{ $t("app.common.viewAll") }} <Icon name="arrow-right" :size="14" /></NuxtLink>
    </div>
    <ul v-if="data.items.length">
      <li v-for="e in data.items" :key="e.id" class="border-t border-line">
        <NuxtLink :to="`/engagements/${e.id}`" class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-4 hover:bg-hover sm:px-5 @[38.5rem]/widget:grid-cols-[minmax(0,1fr)_6.25rem_10rem]">
          <span class="flex min-w-0 items-center gap-3">
            <span class="hidden size-9 shrink-0 place-items-center rounded-lg bg-sunken text-muted sm:grid"><Icon :name="engagementTypeMeta(e.type).icon" :size="18" /></span>
            <span class="min-w-0">
              <span class="block text-base font-semibold tracking-tight [overflow-wrap:anywhere]">{{ e.title }}</span>
              <span class="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted">{{ e.code }} <span class="hidden sm:inline">·</span> {{ testWindow(e) }}</span>
            </span>
          </span>
          <EngagementStatusBadge :status="e.status" size="xs" />
          <span class="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted @[38.5rem]/widget:col-span-1">
            <SeverityBar :counts="e.findings.severity" :bar="false" />
            <span v-if="e.findings.triage">{{ $t("home.engagements.inTriage", { count: e.findings.triage }) }}</span>
            <span v-if="e.findings.inReview">{{ $t("home.engagements.inReview", { count: e.findings.inReview }) }}</span>
          </span>
        </NuxtLink>
      </li>
      <li v-if="data.more" class="border-t border-line">
        <NuxtLink :to="data.everyone ? '/engagements' : '/engagements?mine=1'" class="block px-4 py-3 text-sm font-medium text-accent hover:bg-hover sm:px-5">{{ $t("app.common.more", { count: data.more }) }}</NuxtLink>
      </li>
    </ul>
    <EmptyState v-else compact icon="layers" :title="$t('home.engagements.none')" :description="$t('home.engagements.noneAbout')">
      <LinkButton to="/engagements" size="sm" variant="secondary">{{ $t("home.engagements.browse") }}</LinkButton>
    </EmptyState>
  </section>
</template>
