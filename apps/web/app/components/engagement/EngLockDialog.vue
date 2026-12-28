<script setup lang="ts">
import { passphraseProblem } from "@flawtrail/core";
import { Button, Checkbox, Dialog, ErrorText, Icon, Notice, Spinner, TextArea, toast } from "@flawtrail/ui";

// Locks an engagement away: what that means, a passphrase that is shown once, and typing
// it back from wherever it is kept now. Nothing happens before that.
const props = defineProps<{ engagement: EngagementDetail }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ locked: [] }>();
const base = computed(() => `/api/engagements/${props.engagement.id}/lock`);

interface Before {
  open: number;
  accepted: number;
  unreleased: number;
  links: number;
  backups: { kind: "folder" | "bucket"; days: number; weeks: number } | null;
}
const before = ref<Before | null>(null);
const step = ref<"read" | "keep" | "type">("read");
const reason = ref("");
const evenOpen = ref(false);
const passphrase = ref("");
const typed = ref("");
const busy = ref(false);
const error = ref("");

async function look() {
  before.value = null;
  error.value = "";
  evenOpen.value = false;
  try {
    before.value = await $fetch<Before>(base.value);
  } catch (e) {
    error.value = errorMessage(e);
  }
}
watch(
  open,
  (o) => {
    // It is gone with the dialog, and never shown again.
    passphrase.value = typed.value = "";
    if (!o) return;
    step.value = "read";
    reason.value = "";
    void look();
  },
  { immediate: true },
);

const kept = computed(() => {
  const b = before.value?.backups;
  if (!b) return "Existing backups still contain this data. How long they are kept is set by the server administrator.";
  if (b.kind === "bucket") return "Existing backups still contain this data. Findings are deleted by your backup bucket's lifecycle rules. Evidence files stay in the bucket until somebody deletes them.";
  return `Existing backups still contain this data until the last of them is deleted, in about ${plural(Math.max(b.weeks, Math.ceil(b.days / 7)), "week")}.`;
});

async function make() {
  busy.value = true;
  error.value = "";
  try {
    passphrase.value = (await api<{ passphrase: string }>(base.value, { method: "POST", body: { reason: reason.value, evenOpen: evenOpen.value ? (before.value?.open ?? 0) : 0 }, quiet: true })).passphrase;
    step.value = "keep";
  } catch (e) {
    // Another one was opened in the meantime: they have to read that first.
    await look();
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

const slip = computed(() => (typed.value.trim() ? passphraseProblem(typed.value) : null));
/** While they are still typing, only what is wrong already. */
const problem = computed(() => (slip.value && !slip.value.includes("missing") ? slip.value : null));
async function lock() {
  if (busy.value || !typed.value.trim() || slip.value) return;
  busy.value = true;
  error.value = "";
  try {
    await api(`${base.value}/confirm`, { method: "POST", body: { passphrase: typed.value }, quiet: true });
    open.value = false;
    toast.success(`${props.engagement.code} is being locked`, { description: "This can take a few minutes. You can close this page." });
    emit("locked");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="`Lock ${engagement.code}`" :description="step === 'read' ? 'Encrypts a finished engagement with a passphrase, so its findings can\'t leak.' : undefined" size="lg">
    <template v-if="step === 'read'">
      <ErrorText v-if="error" class="mb-4">{{ error }}</ErrorText>
      <p v-if="!before" class="flex items-center gap-2 py-8 text-sm text-muted"><Spinner v-if="!error" /></p>
      <div v-else class="flex flex-col gap-5 text-sm text-ink-2">
        <div class="grid gap-5 sm:grid-cols-2">
          <section>
            <h3 class="font-semibold text-ink">What is encrypted</h3>
            <p class="mt-1">Findings, evidence, comments, notes, the activity log, checklists, attack paths, scope, the test request, the report, its delivered PDFs and their password, and plugin data. The unencrypted data is deleted from Flawtrail.</p>
            <p class="mt-1">The audit log still shows who did what and when, without titles and details.</p>
          </section>
          <section>
            <h3 class="font-semibold text-ink">What stays readable</h3>
            <p class="mt-1">Code, title, customer, systems, dates and team. The number of findings of each severity, and when they were found and fixed. Who locked it, when and why.</p>
          </section>
        </div>
        <Notice tone="danger" icon="key-round" size="md">
          <p class="font-semibold text-ink">Only the passphrase can unlock it.</p>
          <p class="mt-0.5">You get it in the next step. It is shown once and never stored. If you lose it, everything in this engagement is lost for good. Not even the server administrator can recover it.</p>
        </Notice>
        <ul class="flex flex-col gap-2">
          <li v-if="before.links" class="flex gap-2"><Icon name="link-2-off" :size="15" class="mt-0.5 shrink-0 text-muted" />{{ before.links === 1 ? "One report link is revoked" : `${before.links} report links are revoked` }}, also after you unlock the engagement.</li>
          <li v-if="before.accepted" class="flex gap-2"><Icon name="calendar-clock" :size="15" class="mt-0.5 shrink-0 text-muted" />The risk of {{ plural(before.accepted, "finding") }} is accepted. Nobody is notified if the acceptance expires while the engagement is locked.</li>
          <li v-if="before.unreleased" class="flex gap-2"><Icon name="file-text" :size="15" class="mt-0.5 shrink-0 text-muted" />{{ before.unreleased === 1 ? "One finding was" : `${before.unreleased} findings were` }} never released. {{ before.unreleased === 1 ? "It is" : "They are" }} locked too.</li>
          <li class="flex gap-2"><Icon name="archive" :size="15" class="mt-0.5 shrink-0 text-muted" />{{ kept }}</li>
        </ul>
        <div v-if="before.open" class="rounded-lg bg-warning-soft px-4 py-3">
          <p class="flex items-center gap-2 font-semibold text-ink"><Icon name="triangle-alert" :size="16" class="text-warning" />{{ before.open === 1 ? "One finding is" : `${before.open} findings are` }} still open</p>
          <p class="mt-1 mb-2">{{ before.open === 1 ? "Its owners and assignees can no longer read it, and get no reminders about its due date." : "Their owners and assignees can no longer read them, and get no reminders about their due dates." }}</p>
          <Checkbox v-model="evenOpen" :label="`Lock anyway, with ${plural(before.open, 'open finding')}`" />
        </div>
        <TextArea v-model="reason" label="Reason" :rows="2" autosize placeholder="e.g. The contract ended in 2024" help="Shown to the team and people who can see all engagements while it is locked." />
      </div>
    </template>

    <div v-else-if="step === 'keep'" class="flex flex-col gap-4 text-sm text-ink-2">
      <p>Save this in your password manager, or write it down and keep it in a safe place. <strong class="font-semibold text-ink">You can't see it again.</strong> In the next step you enter it again.</p>
      <SecretToCopy label="Passphrase" :value="passphrase" whole />
      <p class="flex gap-2 text-xs text-muted"><Icon name="info" :size="14" class="mt-px shrink-0" />Make sure somebody else can find it when you aren't available. It never contains 0, 1, i, l or o. Capital letters and hyphens don't matter.</p>
    </div>

    <form v-else id="lock-form" class="flex flex-col gap-4 text-sm text-ink-2" @submit.prevent="lock">
      <TextArea v-model="typed" label="Enter the passphrase from where you saved it" :rows="2" mono autofocus :error="problem" />
      <Notice tone="danger">Nobody can change this engagement once you lock it. When the encrypted copy is verified, the original data is deleted. You can only undo this with the passphrase.</Notice>
      <ErrorText v-if="error">{{ error }}</ErrorText>
    </form>

    <template #footer>
      <template v-if="step === 'read'">
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button variant="primary" :loading="busy" :disabled="!before || (before.open > 0 && !evenOpen)" @click="make">Create passphrase</Button>
      </template>
      <template v-else-if="step === 'keep'">
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button variant="primary" @click="step = 'type'">I have saved it</Button>
      </template>
      <template v-else>
        <Button variant="ghost" class="mr-auto" @click="((typed = ''), (error = ''), (step = 'keep'))">Back</Button>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button variant="danger" type="submit" form="lock-form" :loading="busy" :disabled="!typed.trim() || !!slip">Lock engagement</Button>
      </template>
    </template>
  </Dialog>
</template>
