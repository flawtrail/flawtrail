<script setup lang="ts">
import { READING_HOURS, passphraseProblem } from "@flawtrail/core";
import { Button, Dialog, ErrorText, Segmented, TextArea } from "@flawtrail/ui";

// Opens a locked engagement with its passphrase: to read it for a day, or for good. One that
// is open for reading already can stay open this way.
const props = defineProps<{ engagement: EngagementDetail }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ unlocking: [] }>();

const reading = computed(() => props.engagement.lock.state === "reading");
const choice = ref<"reading" | "good">("reading");
const typed = ref("");
const busy = ref(false);
const error = ref("");
watch(open, () => {
  typed.value = error.value = "";
  choice.value = reading.value ? "good" : "reading";
});
const CHOICES = computed(() => [
  { value: "reading" as const, label: reading.value ? `${READING_HOURS} hours more` : `Read-only for ${READING_HOURS} hours` },
  { value: "good" as const, label: "Permanently" },
]);
const HELP = {
  reading: "The same people as before can read everything, but nobody can make changes. After that it locks again with the same passphrase.",
  good: "The engagement works as before. This passphrase stops working, and you get a new one if you lock it again.",
};

const slip = computed(() => (typed.value.trim() ? passphraseProblem(typed.value) : null));
const problem = computed(() => (slip.value && !slip.value.includes("missing") ? slip.value : null));
async function unlock() {
  if (busy.value || !typed.value.trim() || slip.value) return;
  busy.value = true;
  error.value = "";
  try {
    await api(`/api/engagements/${props.engagement.id}/lock/unlock`, { method: "POST", body: { passphrase: typed.value, reading: choice.value === "reading" }, quiet: true });
    open.value = false;
    emit("unlocking");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="reading ? `Keep ${engagement.code} unlocked` : `Unlock ${engagement.code}`" size="md">
    <form id="unlock-form" class="flex flex-col gap-4" @submit.prevent="unlock">
      <div>
        <Segmented v-model="choice" :options="CHOICES" aria-label="Unlock for" />
        <p class="mt-2 text-sm text-ink-2">{{ HELP[choice] }}</p>
      </div>
      <TextArea v-model="typed" label="Passphrase" autofocus :rows="2" mono :error="problem" help="Seven groups of five characters." />
      <ErrorText v-if="error">{{ error }}</ErrorText>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" type="submit" form="unlock-form" :loading="busy" :disabled="!typed.trim() || !!slip">{{ reading ? "Keep unlocked" : "Unlock" }}</Button>
    </template>
  </Dialog>
</template>
