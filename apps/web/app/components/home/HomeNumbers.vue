<script setup lang="ts">
// What is somebody's to fix, in four numbers that open the list behind them.
const props = defineProps<{ data: WidgetOf<"numbers"> }>();
const numbers = computed(() => [
  { label: $t("home.numbers.open"), value: props.data.mine, to: "/findings", tone: "" },
  { label: $t("home.numbers.overdue"), value: props.data.overdue, to: "/findings?overdue=1", tone: "text-danger" },
  { label: $t("home.numbers.dueSoon"), value: props.data.dueSoon, to: "/findings?sort=due", tone: "text-warning" },
  { label: $t("home.numbers.expiring"), value: props.data.expiring, to: "/findings?scope=accepted", tone: "text-warning" },
]);
</script>

<template>
  <ul :aria-label="$t('home.numbers.label')" class="sk-card grid grid-cols-2 gap-px overflow-hidden bg-line @[30rem]/widget:grid-cols-4">
    <li v-for="n in numbers" :key="n.label" class="grid">
      <NuxtLink :to="n.to" class="flex flex-col gap-1 bg-panel p-4 hover:bg-accent-soft focus-visible:bg-accent-soft">
        <span class="order-2 text-xs font-medium text-muted">{{ n.label }}</span>
        <span :class="['order-1 font-display text-[1.75rem] font-bold leading-tight tabular-nums', (n.value && n.tone) || 'text-ink']">{{ n.value }}</span>
      </NuxtLink>
    </li>
  </ul>
</template>
