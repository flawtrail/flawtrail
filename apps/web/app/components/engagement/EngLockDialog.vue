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
  if (!b) return "Backups that were made before today still have all of it. How long they are kept is up to whoever runs this server.";
  if (b.kind === "bucket") return "Backups that were made before today still have all of it. Findings go when the rules of your bucket for backups delete them. Evidence files stay in it until somebody removes them.";
  return `Backups that were made before today still have all of it, until the last of them is deleted in about ${plural(Math.max(b.weeks, Math.ceil(b.days / 7)), "week")}.`;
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
    toast.success(`${props.engagement.code} is being locked away`, { description: "It can take some minutes. You can close this page." });
    emit("locked");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="`Lock ${engagement.code} away`" :description="step === 'read' ? 'For an engagement that nobody works on any more, and that is still full of ways in.' : undefined" size="lg">
    <template v-if="step === 'read'">
      <ErrorText v-if="error" class="mb-4">{{ error }}</ErrorText>
      <p v-if="!before" class="flex items-center gap-2 py-8 text-sm text-muted"><Spinner v-if="!error" /></p>
      <div v-else class="flex flex-col gap-5 text-sm text-ink-2">
        <div class="grid gap-5 sm:grid-cols-2">
          <section>
            <h3 class="font-semibold text-ink">What is encrypted, and deleted here</h3>
            <p class="mt-1">Findings with everything written about them, evidence, comments, notes, the activity log, checklists, attack paths, scope, what was written when somebody asked for the test, the report and its delivered PDFs with their password, and what plugins keep about it.</p>
            <p class="mt-1">The audit log keeps who did what and when, without names and details.</p>
          </section>
          <section>
            <h3 class="font-semibold text-ink">What can still be read</h3>
            <p class="mt-1">The code, title, customer, systems, dates and team. How many findings there were of each severity, and when they were found and fixed. Who locked it away, when and why.</p>
          </section>
        </div>
        <Notice tone="danger" icon="key-round" size="md">
          <p class="font-semibold text-ink">Only the passphrase opens it again.</p>
          <p class="mt-0.5">It is made in the next step, shown to you once, and kept nowhere. Without it everything in this engagement is lost for good: nobody can get it back, and neither can whoever runs this server.</p>
        </Notice>
        <ul class="flex flex-col gap-2">
          <li v-if="before.links" class="flex gap-2"><Icon name="link-2-off" :size="15" class="mt-0.5 shrink-0 text-muted" />{{ before.links === 1 ? "One link to the report ends" : `${before.links} links to the report end` }}. They don't come back when you unlock it.</li>
          <li v-if="before.accepted" class="flex gap-2"><Icon name="calendar-clock" :size="15" class="mt-0.5 shrink-0 text-muted" />The risk of {{ plural(before.accepted, "finding") }} is accepted. While it is locked away nobody hears when that ends.</li>
          <li v-if="before.unreleased" class="flex gap-2"><Icon name="file-text" :size="15" class="mt-0.5 shrink-0 text-muted" />{{ before.unreleased === 1 ? "One finding was" : `${before.unreleased} findings were` }} never released. {{ before.unreleased === 1 ? "It is" : "They are" }} locked away with the rest.</li>
          <li class="flex gap-2"><Icon name="archive" :size="15" class="mt-0.5 shrink-0 text-muted" />{{ kept }}</li>
        </ul>
        <div v-if="before.open" class="rounded-lg bg-warning-soft px-4 py-3">
          <p class="flex items-center gap-2 font-semibold text-ink"><Icon name="triangle-alert" :size="16" class="text-warning" />{{ before.open === 1 ? "One finding is" : `${before.open} findings are` }} still open</p>
          <p class="mt-1 mb-2">{{ before.open === 1 ? "Whoever fixes it can't read it any more, and nobody is reminded of its deadline." : "Whoever fixes them can't read them any more, and nobody is reminded of their deadlines." }}</p>
          <Checkbox v-model="evenOpen" :label="`Lock it away with ${plural(before.open, 'open finding')}`" />
        </div>
        <TextArea v-model="reason" label="Why" :rows="2" autosize placeholder="e.g. The contract ended in 2024" help="Whoever is on the team, or sees all engagements, can read this while it is locked." />
      </div>
    </template>

    <div v-else-if="step === 'keep'" class="flex flex-col gap-4 text-sm text-ink-2">
      <p>Put this in your password manager, or write it down and keep it where you keep papers that matter. <strong class="font-semibold text-ink">You can't see it again.</strong> In the next step you type it back from there.</p>
      <SecretToCopy label="Passphrase" :value="passphrase" whole />
      <p class="flex gap-2 text-xs text-muted"><Icon name="info" :size="14" class="mt-px shrink-0" />Somebody else should be able to find it too, for when you aren't here. It has no 0, 1, i, l or o, and capitals and hyphens don't matter.</p>
    </div>

    <form v-else id="lock-form" class="flex flex-col gap-4 text-sm text-ink-2" @submit.prevent="lock">
      <TextArea v-model="typed" label="The whole passphrase, from where you keep it now" :rows="2" mono autofocus :error="problem" />
      <Notice tone="danger">From here on nobody can change this engagement. As soon as everything is in the encrypted file and that was read back and compared, it is deleted here. That can't be undone without the passphrase.</Notice>
      <ErrorText v-if="error">{{ error }}</ErrorText>
    </form>

    <template #footer>
      <template v-if="step === 'read'">
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button variant="primary" :loading="busy" :disabled="!before || (before.open > 0 && !evenOpen)" @click="make">Make the passphrase</Button>
      </template>
      <template v-else-if="step === 'keep'">
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button variant="primary" @click="step = 'type'">I have kept it</Button>
      </template>
      <template v-else>
        <Button variant="ghost" class="mr-auto" @click="((typed = ''), (error = ''), (step = 'keep'))">Show it again</Button>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button variant="danger" type="submit" form="lock-form" :loading="busy" :disabled="!typed.trim() || !!slip">Lock it away</Button>
      </template>
    </template>
  </Dialog>
</template>
