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
    toast.success($t("account.away.isOn"), { description: $t("account.away.isOnAbout") });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="!on" class="flex flex-col items-start gap-3 text-sm text-ink-2">
    <p>{{ $t("account.away.isOff", { organisation: me?.org?.name || $t("account.away.yourOrganisation") }) }}</p>
    <Button variant="primary" :loading="busy" @click="turnOn">{{ $t("account.away.turnOn") }}</Button>
    <p class="text-xs text-muted"><TextParts text="account.away.turnOffAgain"><template #link="{ text }"><NuxtLink to="/settings" class="text-accent underline underline-offset-2">{{ text }}</NuxtLink></template></TextParts></p>
  </div>
  <AwayList v-else :items="items" @changed="changes++" />
</template>
