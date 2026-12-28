<script setup lang="ts">
import { KEEP_MONTHS_MAX, monthsAfter } from "@flawtrail/core";
import { Button, DatePicker, Dialog, ErrorText, TextArea, toast } from "@flawtrail/ui";

// Keeps one engagement past the time after which parts of it are deleted, with an end and a
// reason. For its lead, and for administrators from the list in the settings.
const props = defineProps<{ engagement: { id: string; code: string; keepUntil: string | null; keepReason: string } | null }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [] }>();

const until = ref("");
const reason = ref("");
const busy = ref(false);
const error = ref("");
const kept = computed(() => !!props.engagement?.keepUntil && daysFrom(props.engagement.keepUntil) >= 0);
watch(
  open,
  (o) => {
    if (!o) return;
    until.value = dayKey(kept.value ? props.engagement!.keepUntil! : monthsAfter(new Date(), 6));
    reason.value = props.engagement?.keepReason ?? "";
    error.value = "";
  },
  { immediate: true },
);
const wrong = computed(() => {
  if (!until.value) return "Choose a day.";
  if (daysFrom(until.value) < 1) return "Choose a day in the future.";
  return until.value > dayKey(monthsAfter(new Date(), KEEP_MONTHS_MAX)) ? `${KEEP_MONTHS_MAX / 12} years at most. You can extend it again later.` : null;
});
async function save(end: Date | null) {
  if (busy.value || !props.engagement) return;
  busy.value = true;
  error.value = "";
  try {
    await api(`/api/engagements/${props.engagement.id}/keep`, { method: "POST", body: { until: end?.toISOString() ?? null, reason: reason.value }, quiet: true });
    open.value = false;
    toast.success(end ? `${props.engagement.code} is kept until ${formatDate(end, { day: "numeric", month: "long", year: "numeric" })}` : `${props.engagement.code} follows the default retention time again`, end ? undefined : { description: "Nothing is deleted until 30 days after a notice is sent." });
    emit("saved");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="`Keep ${engagement?.code ?? ''} longer`" description="Automatic deletion is paused until the day you choose." size="md">
    <form id="keep-form" class="flex flex-col gap-4" @submit.prevent="!wrong && reason.trim() && save(dayEdge(until, 'end'))">
      <DatePicker v-model="until" label="Until" :error="wrong" />
      <TextArea v-model="reason" label="Reason" :rows="2" autosize placeholder="e.g. There is a dispute about the invoice" help="Shown to the team, administrators and in the audit log." />
      <ErrorText v-if="error">{{ error }}</ErrorText>
    </form>
    <template #footer>
      <Button v-if="kept" variant="ghost" class="mr-auto" :disabled="busy" @click="save(null)">Use the default time</Button>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" type="submit" form="keep-form" :loading="busy" :disabled="!!wrong || !reason.trim()">Keep longer</Button>
    </template>
  </Dialog>
</template>
