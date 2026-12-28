<script setup lang="ts">
import { Button, Icon } from "@flawtrail/ui";

// It is time to test what was tested here once more.
defineProps<{ engagementId: string; again: NonNullable<EngagementDetail["again"]> }>();
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-attention-soft px-4 py-3.5" role="note">
    <Icon name="calendar-clock" :size="18" class="shrink-0 text-warning" />
    <div class="min-w-0 flex-1 basis-60 text-sm text-ink">
      <p v-for="d in again.due" :key="d.name">{{ againText(d.name, d.by, d.state) }}</p>
    </div>
    <Button v-if="again.may" variant="secondary" icon="rotate-ccw" @click="navigateTo(`/ask?again=${engagementId}`)">Request a new test</Button>
  </div>
</template>
