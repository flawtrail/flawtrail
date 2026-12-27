<script setup lang="ts">
import { AWAY_KINDS } from "@flawtrail/core";
import { Avatar, Icon } from "@flawtrail/ui";

// Colleagues who can't be booked in the next 30 days.
defineProps<{ data: WidgetOf<"away"> }>();
</script>

<template>
  <HomeCard :title="$t('home.widgets.away.label')">
    <ul v-if="data.length" class="border-t border-line">
      <li v-for="a in data" :key="a.person.id + a.kind + a.start" class="flex items-center gap-3 border-line px-5 py-3 not-first:border-t">
        <Avatar :name="a.person.name" :size="30" />
        <span class="min-w-0 flex-1">
          <PersonCard :person="a.person"><span class="block truncate text-sm font-medium text-ink group-hover/person:underline">{{ a.person.name }}</span></PersonCard>
          <span class="flex items-center gap-1.5 text-xs text-muted"><Icon :name="AWAY_KINDS[a.kind].icon" :size="13" /><span class="truncate">{{ a.name || $t(`terms.away.${a.kind}`) }}</span></span>
        </span>
        <span class="shrink-0 text-right text-xs text-ink-2">
          {{ a.start === a.end ? formatDate(a.start) : formatDates(a.start, a.end) }}
          <span v-if="daysFrom(a.start) <= 0" class="block font-medium text-accent">{{ $t("home.away.now") }}</span>
        </span>
      </li>
    </ul>
    <p v-else class="border-t border-line p-5 text-sm text-muted">{{ $t("home.away.empty") }}</p>
  </HomeCard>
</template>
