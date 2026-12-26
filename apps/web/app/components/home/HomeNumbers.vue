<script setup lang="ts">
// What is somebody's to fix, in four numbers that open the list behind them.
const props = defineProps<{ data: WidgetOf<"numbers"> }>();
const numbers = computed(() => [
  { label: "Open", value: props.data.mine, to: "/findings", tone: "" },
  { label: "Overdue", value: props.data.overdue, to: "/findings?overdue=1", tone: "text-danger" },
  { label: "Due within 14 days", value: props.data.dueSoon, to: "/findings?sort=due", tone: "text-warning" },
  { label: "Risk acceptances ending", value: props.data.expiring, to: "/findings?scope=accepted", tone: "text-warning" },
]);
</script>

<template>
  <dl aria-label="Your findings" class="sk-card grid grid-cols-2 gap-px overflow-hidden bg-line @[30rem]/widget:grid-cols-4">
    <NuxtLink v-for="n in numbers" :key="n.label" :to="n.to" class="flex flex-col gap-1 bg-panel p-4 hover:bg-accent-soft focus-visible:bg-accent-soft">
      <dt class="order-2 text-xs font-medium text-muted">{{ n.label }}</dt>
      <dd :class="['order-1 font-display text-[1.75rem] font-bold leading-tight tabular-nums', (n.value && n.tone) || 'text-ink']">{{ n.value }}</dd>
    </NuxtLink>
  </dl>
</template>
