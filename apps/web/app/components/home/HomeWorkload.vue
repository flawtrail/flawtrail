<script setup lang="ts">
import { Avatar } from "@flawtrail/ui";

// How full the coming weeks are for everybody who tests.
const props = defineProps<{ data: WidgetOf<"workload"> }>();
const width = (n: number) => ({ width: `${(n / props.data.days) * 100}%` });
const said = ({ booked, away }: { booked: number; away: number }) => (booked ? $t(away ? "home.workload.bookedAndAway" : "home.workload.days", { count: booked, away }) : away ? $t("home.workload.awayDays", { count: away }) : $t("home.workload.free"));
/** Lines as well as another colour, so that it isn't only the colour. */
const STRIPES = "bg-[repeating-linear-gradient(135deg,var(--sk-line-strong)_0_3px,transparent_3px_6px)]";
</script>

<template>
  <HomeCard :title="$t('home.widgets.workload.label')" :about="$t('home.workload.about', { days: data.days })">
    <template v-if="data.people.length">
      <ul class="flex flex-col gap-3 px-5 pb-4">
        <li v-for="p in data.people" :key="p.id" class="flex items-center gap-3">
          <Avatar :name="p.name" :size="28" />
          <span class="min-w-0 flex-1">
            <span class="flex items-baseline justify-between gap-3">
              <PersonCard :person="p"><span class="block truncate text-sm font-medium text-ink group-hover/person:underline">{{ p.name }}</span></PersonCard>
              <span class="shrink-0 text-xs tabular-nums text-muted">{{ said(p) }}</span>
            </span>
            <span class="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-sunken">
              <span v-if="p.booked" class="bg-accent" :style="width(p.booked)" />
              <span v-if="p.away" :class="STRIPES" :style="width(p.away)" />
            </span>
          </span>
        </li>
      </ul>
      <p class="flex gap-4 border-t border-line px-5 py-3 text-xs text-muted" aria-hidden="true">
        <span class="flex items-center gap-1.5"><span class="h-2 w-4 rounded-full bg-accent" />{{ $t("home.workload.booked") }}</span>
        <span class="flex items-center gap-1.5"><span :class="['h-2 w-4 rounded-full bg-sunken', STRIPES]" />{{ $t("home.workload.away") }}</span>
      </p>
    </template>
    <p v-else class="border-t border-line p-5 text-sm text-muted">{{ $t("home.workload.empty") }}</p>
  </HomeCard>
</template>
