<script setup lang="ts">
const props = defineProps<{ since: string | null; recoveryCodesLeft: number; offered: boolean; required: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const FEW = 3;

// One dialog for all three: confirm who you are, then what was asked for.
const TASKS = {
  "turn-on": { title: "Turn on the second step", url: "start", button: "Continue" },
  "recovery-codes": { title: "New recovery codes", url: "recovery-codes", button: "Make new codes" },
  "turn-off": { title: "Turn off the second step", url: "turn-off", button: "Turn off" },
} as const;
const task = ref<keyof typeof TASKS>("turn-on");
const open = ref(false);
const password = ref("");
const setup = ref<{ secret: string; address: string } | null>(null);
const code = ref("");
const recoveryCodes = ref<string[]>([]);
const busy = ref(false);
const error = ref("");
function start(t: keyof typeof TASKS) {
  task.value = t;
  open.value = true;
}
// Nothing secret lingers once the dialog is gone.
watch(open, (o) => {
  if (o) return;
  password.value = code.value = error.value = "";
  setup.value = null;
  recoveryCodes.value = [];
});

async function attempt(work: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await work();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
const alsoSignedOut = (n: number) => (n ? { description: `Signed out ${plural(n, "other session")}.` } : undefined);
const confirm = () =>
  attempt(async () => {
    const r = await $fetch<{ secret: string; address: string } & { recoveryCodes: string[] } & { signedOut: number }>(`/api/account/second-step/${TASKS[task.value].url}`, { method: "POST", body: { password: password.value } });
    password.value = "";
    if (task.value === "turn-on") return void (setup.value = r);
    if (task.value === "recovery-codes") recoveryCodes.value = r.recoveryCodes;
    else {
      open.value = false;
      toast.success("Second step turned off", alsoSignedOut(r.signedOut));
    }
    emit("changed");
  });
const turnOn = () =>
  attempt(async () => {
    try {
      const r = await $fetch<{ recoveryCodes: string[]; signedOut: number }>("/api/account/second-step/turn-on", { method: "POST", body: { code: code.value.replace(/\s/g, "") } });
      recoveryCodes.value = r.recoveryCodes;
      toast.success("Second step turned on", alsoSignedOut(r.signedOut));
      emit("changed");
    } finally {
      code.value = "";
    }
  });
</script>

<template>
  <SettingsSection title="Second step" description="After your password you also type a code from your phone, so a stolen password isn't enough. Passkeys and your organisation's sign-in don't ask for one.">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-sm border border-line px-4 py-3">
      <div class="min-w-0">
        <p class="text-sm text-ink">{{ since ? "On" : "Off" }}</p>
        <p v-if="since" class="text-xs text-muted">Since {{ formatDate(since, { day: "numeric", month: "long", year: "numeric" }) }}. {{ offered ? `${plural(recoveryCodesLeft, "recovery code")} left.` : "Password sign-in is turned off, so nothing asks for it now." }}</p>
        <p v-else class="text-xs text-muted">{{ required ? "Your organisation asks you to set one up the next time you sign in with your password." : "Your password alone signs you in." }}</p>
      </div>
      <div v-if="since" class="flex flex-wrap gap-2">
        <Button variant="secondary" @click="start('recovery-codes')">New recovery codes</Button>
        <Button variant="ghost" @click="start('turn-off')">Turn off</Button>
      </div>
      <Button v-else variant="secondary" icon="smartphone" @click="start('turn-on')">Turn on</Button>
    </div>
    <p v-if="since && offered && recoveryCodesLeft <= FEW" class="flex items-start gap-2 rounded-sm bg-warning-soft px-3 py-2 text-sm text-ink">
      <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0 text-warning" />
      {{ recoveryCodesLeft ? `Only ${plural(recoveryCodesLeft, "recovery code")} left.` : "You have no recovery codes left." }} Make new ones while you still have your phone. Without either, only an administrator can let you in.
    </p>
    <p class="text-xs text-muted">A code doesn't stop a fake sign-in page that asks for it right after your password. A passkey does.</p>

    <Dialog v-model:open="open" :title="recoveryCodes.length ? 'Save your recovery codes' : TASKS[task].title" :size="recoveryCodes.length ? 'md' : 'sm'">
      <RecoveryCodes v-if="recoveryCodes.length" :codes="recoveryCodes" />
      <form v-else id="second-step" class="flex flex-col gap-4" @submit.prevent="setup ? turnOn() : confirm()">
        <SecondStepScan v-if="setup" v-model="code" v-bind="setup" />
        <template v-else>
          <p v-if="task === 'recovery-codes'" class="text-sm text-ink-2">You get ten new codes, and the ones you have now stop working.</p>
          <p v-if="task === 'turn-off'" class="text-sm text-ink-2">
            {{ required ? "Your organisation asks for one, so you set it up again the next time you sign in with your password. New phone? Turn it on again right away: until you do, whoever has your password could." : "After this, your password alone signs you in. New phone? Turn it on again right away." }}
          </p>
          <TextField v-if="offered" v-model="password" label="Current password" type="password" autocomplete="current-password" help="To confirm it's you." required autofocus />
          <p v-else class="text-sm text-ink-2">You must have signed in within the last 10 minutes. This confirms it's you.</p>
        </template>
        <ErrorText v-if="error">{{ error }}</ErrorText>
      </form>
      <template #footer>
        <Button v-if="recoveryCodes.length" variant="primary" @click="open = false">I've saved them</Button>
        <template v-else>
          <Button variant="ghost" @click="open = false">Cancel</Button>
          <Button type="submit" form="second-step" :variant="task === 'turn-off' ? 'danger' : 'primary'" :loading="busy" :disabled="!!setup && !code.trim()">{{ setup ? "Turn on" : TASKS[task].button }}</Button>
        </template>
      </template>
    </Dialog>
  </SettingsSection>
</template>
