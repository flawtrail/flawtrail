<script setup lang="ts">
import { Button, ErrorText } from "@flawtrail/ui";

// Where a password leads when the organisation asks for a second step and this
// person has none yet: they set it up before they see anything else.

definePageMeta({ layout: "bare" });
useHead({ title: "Set up your second step" });

const route = useRoute();
const { me, refresh } = useMe();
const { data: options } = await useFetch("/api/auth/providers");
const setup = ref<{ secret: string; address: string } | null>(null);
const recoveryCodes = ref<string[]>([]);
const code = ref("");
const busy = ref(false);
const error = ref("");

async function failed(e: unknown) {
  error.value = errorMessage(e, "That didn't work. Try again.");
  if ((e as { statusCode?: number }).statusCode !== 401) return;
  await refresh();
  await navigateTo({ path: "/login", query: { error: error.value, next: safePath(route.query.next) } });
}
async function start() {
  error.value = "";
  busy.value = true;
  try {
    setup.value = await $fetch("/api/auth/second-step/start", { method: "POST" });
  } catch (e) {
    await failed(e);
  } finally {
    busy.value = false;
  }
}
onMounted(start);

async function turnOn() {
  error.value = "";
  busy.value = true;
  try {
    recoveryCodes.value = (await $fetch<{ recoveryCodes: string[] }>("/api/auth/second-step/turn-on", { method: "POST", body: { code: code.value.replace(/\s/g, "") } })).recoveryCodes;
  } catch (e) {
    code.value = "";
    await failed(e);
  } finally {
    busy.value = false;
  }
}
async function goOn() {
  busy.value = true;
  await refresh();
  await navigateTo(safePath(route.query.next));
}
async function signOut() {
  await $fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  me.value = null;
  await navigateTo("/login");
}
</script>

<template>
  <SignInFrame
    :title="recoveryCodes.length ? 'Save your recovery codes' : 'Set up your second step'"
    :description="recoveryCodes.length ? undefined : `${options?.orgName || 'Your organisation'} asks for a code from your phone after your password, so a stolen password isn't enough.`"
  >
    <div v-if="recoveryCodes.length" class="mt-4">
      <RecoveryCodes :codes="recoveryCodes" />
      <Button variant="primary" size="md" :loading="busy" class="mt-6 h-11 w-full justify-center text-base" @click="goOn">I've saved them</Button>
    </div>
    <template v-else>
      <form class="mt-6 flex flex-col gap-5" method="post" @submit.prevent="turnOn">
        <SecondStepScan v-if="setup" v-model="code" v-bind="setup" />
        <ErrorText v-if="error">{{ error }}</ErrorText>
        <Button v-if="setup" type="submit" variant="primary" size="md" :loading="busy" :disabled="!code.trim()" class="h-11 w-full justify-center text-base">Turn on and continue</Button>
        <Button v-else-if="error" variant="secondary" size="md" class="w-full justify-center" @click="start">Try again</Button>
        <p v-else class="text-sm text-muted" role="status">Making a QR code…</p>
      </form>
      <Button variant="ghost" size="sm" class="mt-4 w-full justify-center" @click="signOut">Sign out</Button>
    </template>
  </SignInFrame>
</template>
