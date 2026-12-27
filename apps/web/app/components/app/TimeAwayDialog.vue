<script setup lang="ts">
import { Dialog, ErrorText, LoadingText } from "@flawtrail/ui";
import type { AwayItem } from "../settings/AwayList.vue";

const { open, changes } = useTimeAway();
const items = ref<AwayItem[] | null>(null);
const error = ref("");

async function load() {
  error.value = "";
  try {
    items.value = (await api<{ items: AwayItem[] }>("/api/away", { quiet: true })).items;
  } catch (e) {
    error.value = errorMessage(e);
  }
}
watch(open, (now) => {
  if (!now) return;
  items.value = null;
  void load();
});
watch(changes, () => open.value && load());

// A link in it leads to another page.
const route = useRoute();
watch(() => route.fullPath, () => (open.value = false));
</script>

<template>
  <Dialog v-model:open="open" :title="$t('account.away.title')" :description="$t('account.away.about')">
    <ErrorText v-if="error">{{ error }}</ErrorText>
    <TimeAway v-else-if="items" :items="items" />
    <LoadingText v-else />
  </Dialog>
</template>
