<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// One line between the bar and the designer.
withDefaults(defineProps<{ icon: string; tone?: "accent" | "danger" }>(), { tone: "accent" });
</script>

<template>
  <div role="status" :class="['flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-4 py-2 text-sm text-ink-2', tone === 'danger' ? 'bg-danger-soft' : 'bg-accent-soft']">
    <Icon :name="icon" :size="15" :class="['shrink-0', tone === 'danger' ? 'text-danger' : 'text-accent']" />
    <p class="min-w-0 flex-1 [overflow-wrap:anywhere]"><slot /></p>
    <slot name="action" />
  </div>
</template>
