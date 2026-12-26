<script setup lang="ts">
import { Button } from "@flawtrail/ui";

// Under a list that has more than is on the page (see useShown).
defineProps<{ here: number; total: number; pending?: boolean }>();
const emit = defineEmits<{ more: [] }>();
</script>

<template>
  <div v-if="total > here" class="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 pt-5 text-sm text-muted">
    <span class="tabular-nums">{{ here.toLocaleString("en-GB") }} of {{ total.toLocaleString("en-GB") }}</span>
    <span v-if="here >= 1000">Search or filter to find the rest.</span>
    <Button v-else size="sm" variant="secondary" :loading="pending" @click="emit('more')">Show more</Button>
  </div>
</template>
