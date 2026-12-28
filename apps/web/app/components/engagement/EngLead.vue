<script setup lang="ts">
import { Button, Icon, TextButton, TextField } from "@flawtrail/ui";

// What becomes of a lead: a finding, or done, with a word on what came of it.

const props = defineProps<{ lead: { id: string; doneAt: string | null; outcome: string }; editable: boolean }>();
const emit = defineEmits<{ changed: []; finding: [] }>();

const finishing = ref(false);
const outcome = ref("");
const busy = ref(false);
async function change(body: { done: boolean; outcome?: string }) {
  if (busy.value) return;
  busy.value = true;
  try {
    await api(`/api/notes/${props.lead.id}`, { method: "PATCH", body });
    finishing.value = false;
    emit("changed");
  } finally {
    busy.value = false;
  }
}
function finish() {
  outcome.value = props.lead.outcome;
  finishing.value = true;
}
</script>

<template>
  <p v-if="lead.doneAt" class="mt-1.5 flex items-start gap-1.5 text-sm text-muted">
    <Icon name="circle-check" :size="14" class="mt-[3px] shrink-0 text-success" />
    <span class="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{{ lead.outcome || $t("engagements.lead.done") }}</span>
    <TextButton v-if="editable" class="shrink-0" @click="change({ done: false })">{{ $t("engagements.lead.reopen") }}</TextButton>
  </p>
  <form v-else-if="finishing" class="mt-2 flex flex-wrap items-center gap-2" @submit.prevent="change({ done: true, outcome: outcome.trim() })" @keydown.esc.stop="finishing = false">
    <TextField v-model="outcome" class="min-w-0 basis-full sm:flex-1 sm:basis-0" size="sm" :maxlength="2000" :placeholder="$t('engagements.lead.outcomeHint')" :aria-label="$t('engagements.lead.outcome')" autofocus />
    <div class="ml-auto flex gap-2">
      <Button size="xs" variant="ghost" @click="finishing = false">{{ $t("app.common.cancel") }}</Button>
      <Button size="xs" variant="primary" type="submit" :loading="busy">{{ $t("engagements.lead.markDone") }}</Button>
    </div>
  </form>
  <div v-else-if="editable" class="mt-2 flex flex-wrap gap-2">
    <Button size="xs" icon="bug" @click="emit('finding')">{{ $t("engagements.lead.createFinding") }}</Button>
    <Button size="xs" variant="ghost" icon="check" @click="finish">{{ $t("engagements.lead.markDone") }}</Button>
  </div>
</template>
