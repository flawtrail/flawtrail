<script setup lang="ts">
import { Button, EmptyState } from "@flawtrail/ui";

// Instead of a list that couldn't be loaded, so that the page doesn't say there is nothing
// (see canFail in composables/useLoaded.ts).
const props = defineProps<{ title: string; again: () => Promise<unknown>; compact?: boolean }>();
const busy = ref(false);
async function retry() {
  busy.value = true;
  await props.again();
  busy.value = false;
}
</script>

<template>
  <EmptyState icon="circle-alert" :title="title" :description="$t('app.error.failed')" :compact="compact" role="alert">
    <Button size="sm" icon="rotate-ccw" :loading="busy" @click="retry">{{ $t("app.common.tryAgain") }}</Button>
  </EmptyState>
</template>
