<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// The systems somebody owns, with what is open on each.
defineProps<{ data: WidgetOf<"systems"> }>();
const id = useId();
</script>

<template>
  <section class="sk-card overflow-hidden" :aria-labelledby="id">
    <div class="flex items-center justify-between gap-4 px-5 py-4">
      <h2 :id="id" class="sk-card-title">{{ $t("home.widgets.systems.label") }}</h2>
      <NuxtLink to="/systems" class="sk-action">{{ $t("app.common.viewAll") }} <Icon name="arrow-right" :size="14" /></NuxtLink>
    </div>
    <ul>
      <li v-for="s in data" :key="s.id" class="border-t border-line">
        <NuxtLink :to="`/systems/${s.id}`" class="flex flex-col gap-2 px-5 py-4 hover:bg-hover">
          <span class="flex items-baseline gap-2">
            <span class="truncate text-base font-medium text-ink">{{ s.name }}</span>
            <span class="font-mono text-xs text-muted">{{ s.key }}</span>
            <span v-if="s.risk.overdue" class="ml-auto shrink-0 text-xs font-medium text-danger">{{ $t("home.overdue", { count: s.risk.overdue }) }}</span>
          </span>
          <SeverityBar v-if="Object.values(s.risk.open).some((n) => n > 0)" :counts="s.risk.open" />
          <span v-else class="text-xs text-muted">{{ $t("home.systems.nothingOpen") }}</span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
