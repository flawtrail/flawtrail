<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// The red panel that goes with everything from an untrusted repository.
defineProps<{ title: string }>();
</script>

<template>
  <section class="rounded-lg border border-danger bg-danger-soft px-4 py-3 text-sm leading-relaxed text-ink-2" :aria-label="title">
    <p class="flex items-center gap-2 font-semibold text-danger"><Icon name="shield-alert" :size="17" class="shrink-0" />{{ title }}</p>
    <div class="mt-1 flex flex-col gap-2 [overflow-wrap:anywhere]"><slot /></div>
  </section>
</template>
