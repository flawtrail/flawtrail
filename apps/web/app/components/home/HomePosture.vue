<script setup lang="ts">
import { SEVERITIES, type Severity, type SeverityCounts } from "@flawtrail/core";

// Open released findings by severity, and what is overdue among them.
const props = defineProps<{ open: SeverityCounts; overdue: number }>();
const highlighted = ref<Severity | null>(null);
const total = computed(() => SEVERITIES.reduce((n, s) => n + props.open[s], 0));
const shown = computed(() => SEVERITIES.filter((s) => s !== "info" || props.open.info).map((key) => ({ key, count: props.open[key], label: sevLabel(key) })));
</script>

<template>
  <section class="sk-card p-5" aria-labelledby="h-posture">
    <div class="flex items-center justify-between gap-2">
      <h2 id="h-posture" class="sk-card-title">{{ $t("home.widgets.posture.label") }}</h2>
      <NuxtLink to="/insights" class="sk-action">{{ $t("app.menu.insights") }} <Icon name="arrow-right" :size="14" /></NuxtLink>
    </div>
    <div class="flex items-center justify-evenly gap-4 py-5">
      <NuxtLink to="/findings?status=open" class="relative grid aspect-square w-[46%] max-w-[154px] place-items-center rounded-full">
        <span class="sr-only">{{ $t("home.posture.totalLabel", { count: total }) }}</span>
        <SeverityRing :counts="open" :highlighted="highlighted" class="absolute inset-0" />
        <span class="flex flex-col items-center gap-0.5" aria-hidden="true">
          <strong class="font-display text-[1.75rem] font-extrabold leading-none tracking-tighter sm:text-[2rem]">{{ highlighted ? open[highlighted] : total }}</strong>
          <span class="text-xs text-muted">{{ highlighted ? sevLabel(highlighted) : $t("home.posture.total") }}</span>
        </span>
      </NuxtLink>
      <ul class="flex flex-1 flex-col" :aria-label="$t('home.posture.bySeverity')">
        <li v-for="s in shown" :key="s.key">
          <NuxtLink
            :to="`/findings?severity=${s.key}&status=open`"
            class="flex min-h-8 items-center gap-2 rounded-md px-1.5 text-sm text-ink-2 hover:bg-hover"
            @mouseenter="highlighted = s.key" @mouseleave="highlighted = null"
            @focus="highlighted = s.key" @blur="highlighted = null"
          >
            <span :class="['size-2.5 rounded-xs', SEV_BG[s.key]]" />{{ s.label }}
            <span class="ml-auto font-semibold tabular-nums text-ink">{{ s.count }}</span>
          </NuxtLink>
        </li>
      </ul>
    </div>
    <NuxtLink v-if="overdue" to="/findings?overdue=1" class="flex items-center gap-2 rounded-md bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger hover:underline">
      <Icon name="alarm-clock" :size="16" />{{ $t("home.posture.overdue", { count: overdue }) }}<Icon class="ml-auto" name="chevron-right" :size="15" />
    </NuxtLink>
    <p v-else class="flex items-center gap-2 rounded-md bg-success-soft px-3 py-2.5 text-sm text-success"><Icon name="circle-check" :size="16" />{{ $t("home.posture.noneOverdue") }}</p>
  </section>
</template>
