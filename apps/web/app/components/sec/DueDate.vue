<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// The SLA deadline of an open finding: quiet until it matters.
const props = defineProps<{ dueAt: string | null; status?: string | null; compact?: boolean }>();
const closed = computed(() => !!props.status && remediationMeta(props.status).closed);
const due = computed(() => (closed.value ? null : dueText(props.dueAt)));
</script>

<template>
  <span v-if="due" :class="['inline-flex items-center gap-1 text-xs whitespace-nowrap', due.overdue ? 'font-semibold text-danger' : due.soon ? 'font-medium text-warning' : 'text-muted']" :title="dueAt ? `Due ${formatDate(dueAt, { day: 'numeric', month: 'long', year: 'numeric' })}` : undefined">
    <Icon v-if="due.overdue" name="alarm-clock" :size="13" />
    {{ compact ? (due.overdue ? `${due.text.split(' ')[0]}d late` : formatDate(dueAt!)) : due.text }}
  </span>
  <span v-else-if="!closed && !dueAt && status" class="text-xs text-faint">No deadline</span>
</template>
