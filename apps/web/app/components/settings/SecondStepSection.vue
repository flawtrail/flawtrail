<script setup lang="ts">
const props = defineProps<{ since: string | null; recoveryCodesLeft: number; offered: boolean; required: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const FEW = 3;

// One dialog for all three: confirm who you are, then what was asked for.
const TASKS = {
  "turn-on": { title: $t("account.secondStep.turnOnTitle"), url: "start", button: $t("app.common.continue") },
  "recovery-codes": { title: $t("account.secondStep.newCodes"), url: "recovery-codes", button: $t("account.secondStep.makeCodes") },
  "turn-off": { title: $t("account.secondStep.turnOffTitle"), url: "turn-off", button: $t("app.common.turnOff") },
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
const alsoSignedOut = (n: number) => (n ? { description: $t("account.secondStep.signedOut", { count: n }) } : undefined);
const confirm = () =>
  attempt(async () => {
    const r = await $fetch<{ secret: string; address: string } & { recoveryCodes: string[] } & { signedOut: number }>(`/api/account/second-step/${TASKS[task.value].url}`, { method: "POST", body: { password: password.value } });
    password.value = "";
    if (task.value === "turn-on") return void (setup.value = r);
    if (task.value === "recovery-codes") recoveryCodes.value = r.recoveryCodes;
    else {
      open.value = false;
      toast.success($t("account.secondStep.turnedOff"), alsoSignedOut(r.signedOut));
    }
    emit("changed");
  });
const turnOn = () =>
  attempt(async () => {
    try {
      const r = await $fetch<{ recoveryCodes: string[]; signedOut: number }>("/api/account/second-step/turn-on", { method: "POST", body: { code: code.value.replace(/\s/g, "") } });
      recoveryCodes.value = r.recoveryCodes;
      toast.success($t("account.secondStep.turnedOn"), alsoSignedOut(r.signedOut));
      emit("changed");
    } finally {
      code.value = "";
    }
  });
</script>

<template>
  <SettingsSection :title="$t('account.secondStep.title')" :description="$t('account.secondStep.about')">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-sm border border-line px-4 py-3">
      <div class="min-w-0">
        <p class="text-sm text-ink">{{ since ? $t("app.common.on") : $t("app.common.off") }}</p>
        <p v-if="since" class="text-xs text-muted">{{ $t("account.secondStep.since", { date: formatDate(since, { day: "numeric", month: "long", year: "numeric" }) }) }} {{ offered ? $t("account.secondStep.codesLeft", { count: recoveryCodesLeft }) : $t("account.secondStep.notAsked") }}</p>
        <p v-else class="text-xs text-muted">{{ required ? $t("account.secondStep.asked") : $t("account.secondStep.passwordAlone") }}</p>
      </div>
      <div v-if="since" class="flex flex-wrap gap-2">
        <Button variant="secondary" @click="start('recovery-codes')">{{ $t("account.secondStep.newCodes") }}</Button>
        <Button variant="ghost" @click="start('turn-off')">{{ $t("app.common.turnOff") }}</Button>
      </div>
      <Button v-else variant="secondary" icon="smartphone" @click="start('turn-on')">{{ $t("app.common.turnOn") }}</Button>
    </div>
    <p v-if="since && offered && recoveryCodesLeft <= FEW" class="flex items-start gap-2 rounded-sm bg-warning-soft px-3 py-2 text-sm text-ink">
      <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0 text-warning" />
      {{ recoveryCodesLeft ? $t("account.secondStep.fewCodes", { count: recoveryCodesLeft }) : $t("account.secondStep.noCodes") }} {{ $t("account.secondStep.makeNew") }}
    </p>
    <p class="text-xs text-muted">{{ $t("account.secondStep.phishing") }}</p>

    <Dialog v-model:open="open" :title="recoveryCodes.length ? $t('signin.setup.saveCodes') : TASKS[task].title" :size="recoveryCodes.length ? 'md' : 'sm'">
      <RecoveryCodes v-if="recoveryCodes.length" :codes="recoveryCodes" />
      <form v-else id="second-step" class="flex flex-col gap-4" @submit.prevent="setup ? turnOn() : confirm()">
        <SecondStepScan v-if="setup" v-model="code" v-bind="setup" />
        <template v-else>
          <p v-if="task === 'recovery-codes'" class="text-sm text-ink-2">{{ $t("account.secondStep.newCodesAbout") }}</p>
          <p v-if="task === 'turn-off'" class="text-sm text-ink-2">
            {{ required ? $t("account.secondStep.offAsked") : $t("account.secondStep.offAlone") }}
          </p>
          <TextField v-if="offered" v-model="password" :label="$t('account.password.current')" type="password" autocomplete="current-password" :help="$t('account.password.confirm')" required autofocus />
          <p v-else class="text-sm text-ink-2">{{ $t("account.password.recent") }}</p>
        </template>
        <ErrorText v-if="error">{{ error }}</ErrorText>
      </form>
      <template #footer>
        <Button v-if="recoveryCodes.length" variant="primary" @click="open = false">{{ $t("signin.setup.saved") }}</Button>
        <template v-else>
          <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
          <Button type="submit" form="second-step" :variant="task === 'turn-off' ? 'danger' : 'primary'" :loading="busy" :disabled="!!setup && !code.trim()">{{ setup ? $t("app.common.turnOn") : TASKS[task].button }}</Button>
        </template>
      </template>
    </Dialog>
  </SettingsSection>
</template>
