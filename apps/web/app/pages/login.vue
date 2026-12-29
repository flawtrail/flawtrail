<script setup lang="ts">
import { browserSupportsWebAuthn, browserSupportsWebAuthnAutofill, WebAuthnAbortService } from "@simplewebauthn/browser";
import { Button, ErrorText, TextField } from "@flawtrail/ui";
import { useIntervalFn } from "@vueuse/core";

definePageMeta({ layout: "bare" });
useHead({ title: $t("signin.login.title") });

const route = useRoute();
const { goOn } = useMe();
const { data: options } = await useFetch("/api/auth/providers");

const email = ref(typeof route.query.email === "string" ? route.query.email : "");
const password = ref("");
const busy = ref(false);
const error = useSaid();

const next = computed(() => safePath(route.query.next));

const enter = () => goOn(next.value);

async function submit() {
  error.value = "";
  busy.value = true;
  try {
    await $fetch("/api/auth/login", { method: "POST", body: { email: email.value, password: password.value } });
    await enter();
  } catch (e) {
    error.value = errorMessage(e, $t("signin.login.failed"));
  } finally {
    busy.value = false;
  }
}

// ── Passkeys ──
const passkeys = ref(!!options.value?.passkeys);
const passkeyBusy = ref(false);
// A new challenge replaces the last one, so the button waits for a request the
// suggestions still have under way.
let suggesting: Promise<unknown> = Promise.resolve();
let suggestedAt = 0;
let mounted = false;

async function pickPasskey() {
  error.value = "";
  passkeyBusy.value = true;
  try {
    await suggesting;
    await signInWithPasskey(await passkeySignInOptions());
    await enter();
  } catch (e) {
    error.value = passkeyError(e);
    void suggestPasskeys();
  } finally {
    passkeyBusy.value = false;
  }
}

/** Offer passkeys among the email field's suggestions. Quiet when it can't: the button is there too. */
async function suggestPasskeys() {
  suggestedAt = Date.now();
  const request = passkeySignInOptions().catch(() => null);
  suggesting = request;
  const optionsJSON = await request;
  if (!optionsJSON || passkeyBusy.value || !mounted) return;
  try {
    await signInWithPasskey(optionsJSON, true);
    await enter();
  } catch (e) {
    if (!isPasskeyPromptError(e)) error.value = passkeyError(e);
  }
}

onMounted(async () => {
  mounted = true;
  if (!browserSupportsWebAuthn()) passkeys.value = false;
  if (!passkeys.value || options.value?.password === false || !(await browserSupportsWebAuthnAutofill())) return;
  void suggestPasskeys();
  // The challenge lasts five minutes; renew it while someone is looking.
  resume();
});
const { resume } = useIntervalFn(
  () => {
    if (!document.hidden && !passkeyBusy.value && Date.now() - suggestedAt > 4 * 60_000) void suggestPasskeys();
  },
  10_000,
  { immediate: false },
);
onBeforeUnmount(() => {
  mounted = false;
  WebAuthnAbortService.cancelCeremony();
});
</script>

<template>
  <DemoPeople v-if="options?.demo" :people="options.demo.people" :every="options.demo.every" :next="next" :error="error" />
  <SignInFrame v-else :title="$t('signin.login.title')" :description="options?.orgName ? $t('signin.login.continueTo', { organisation: options.orgName }) : $t('signin.login.continueToWorkspace')">
    <div v-if="options?.providers?.length || passkeys" class="mt-8 flex flex-col gap-2">
      <Button
        v-for="p in options?.providers"
        :key="p.id"
        as="a"
        :href="`/api/auth/oauth/${p.id}${next === '/' ? '' : `?next=${encodeURIComponent(next)}`}`"
        variant="secondary"
        size="md"
        :icon="p.type === 'microsoft' ? 'building-2' : 'key-round'"
        class="w-full justify-center"
      >
        {{ $t("signin.login.with", { provider: p.label }) }}
      </Button>
      <Button v-if="passkeys" variant="secondary" size="md" icon="fingerprint" class="w-full justify-center" :loading="passkeyBusy" @click="pickPasskey">{{ $t("signin.login.withPasskey") }}</Button>
    </div>

    <div v-if="(options?.providers?.length || passkeys) && options?.password" class="my-6 flex items-center gap-3 text-xs text-faint">
      <span class="h-px flex-1 bg-line" />
      {{ $t("signin.login.orWithEmail") }}
      <span class="h-px flex-1 bg-line" />
    </div>

    <form
      v-if="options?.password !== false"
      method="post"
      action="/api/auth/login"
      :class="['flex flex-col gap-4', !options?.providers?.length && !passkeys && 'mt-8']"
      @submit.prevent="submit"
    >
      <input type="hidden" name="next" :value="next" />
      <TextField v-model="email" :label="$t('app.common.email')" type="email" autocomplete="username webauthn" required autofocus name="email" />
      <TextField v-model="password" :label="$t('app.common.password')" type="password" autocomplete="current-password" required name="password" />
      <ErrorText v-if="error">{{ error }}</ErrorText>
      <Button type="submit" variant="primary" size="md" :loading="busy" class="mt-2 h-11 w-full justify-center text-base" icon-right="arrow-right">{{ $t("signin.login.title") }}</Button>
    </form>
    <p v-else-if="error" class="mt-4 text-sm text-danger" role="alert">{{ error }}</p>
    <p class="mt-6 text-center text-xs text-muted">{{ $t("signin.login.managed") }}</p>
  </SignInFrame>
</template>
