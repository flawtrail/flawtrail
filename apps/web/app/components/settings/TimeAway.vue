<script setup lang="ts">
import { Button } from "@flawtrail/ui";
import type { AwayItem } from "./AwayList.vue";

// One's own time away, in Your account and in the window that the menu opens.
// While it is off, whoever may turn it on does that right here. Both read it
// again when `changes` goes up.
defineProps<{ items: AwayItem[] }>();
const { me, refresh: refreshMe } = useMe();
const { on, changes } = useTimeAway();
const busy = ref(false);

async function turnOn() {
  busy.value = true;
  try {
    await api("/api/settings", { method: "PATCH", body: { timeAway: true } });
    await refreshMe();
    changes.value++;
    toast.success("Time away is on", { description: "Everybody who tests can add theirs now." });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="!on" class="flex flex-col items-start gap-3 text-sm text-ink-2">
    <p>This is off for {{ me?.org?.name || "your organisation" }}. When you turn it on, everybody who tests can add their holidays, conferences and training, and whoever plans tests sees them.</p>
    <Button variant="primary" :loading="busy" @click="turnOn">Turn it on</Button>
    <p class="text-xs text-muted">You can turn it off again under <NuxtLink to="/settings" class="text-accent underline underline-offset-2">Organisation and SLAs</NuxtLink>.</p>
  </div>
  <AwayList v-else :items="items" @changed="changes++" />
</template>
