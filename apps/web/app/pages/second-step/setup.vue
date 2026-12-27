<script setup lang="ts">
import { Button, ErrorText } from "@flawtrail/ui";

// Where a password leads when the organisation asks for a second step and this
// person has none yet: they set it up before they see anything else.

definePageMeta({ layout: "bare" });
useHead({ title: $t("signin.setup.title") });

const route = useRoute();
const { me, refresh, goOn: enter } = useMe();
const { data: options } = await useFetch("/api/auth/providers");
const setup = ref<{ secret: string; address: string } | null>(null);
const recoveryCodes = ref<string[]>([]);
const code = ref("");
const busy = ref(false);
const error = ref("");

async function failed(e: unknown) {
  error.value = errorMessage(e, $t("app.common.failed"));
  if ((e as { statusCode?: number }).statusCode !== 401) return;
  await refresh();
  useState("said").value = error.value;
  await navigateTo({ path: "/login", query: { next: safePath(route.query.next) } });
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
  await enter(safePath(route.query.next));
}
async function signOut() {
  await $fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  me.value = null;
  await navigateTo("/login");
}
</script>

<template>
  <SignInFrame
    :title="recoveryCodes.length ? $t('signin.setup.saveCodes') : $t('signin.setup.title')"
    :description="recoveryCodes.length ? undefined : $t(options?.orgName ? 'signin.setup.askedBy' : 'signin.setup.asked', { organisation: options?.orgName ?? '' })"
  >
    <div v-if="recoveryCodes.length" class="mt-4">
      <RecoveryCodes :codes="recoveryCodes" />
      <Button variant="primary" size="md" :loading="busy" class="mt-6 h-11 w-full justify-center text-base" @click="goOn">{{ $t("signin.setup.saved") }}</Button>
    </div>
    <template v-else>
      <form class="mt-6 flex flex-col gap-5" method="post" @submit.prevent="turnOn">
        <SecondStepScan v-if="setup" v-model="code" v-bind="setup" />
        <ErrorText v-if="error">{{ error }}</ErrorText>
        <Button v-if="setup" type="submit" variant="primary" size="md" :loading="busy" :disabled="!code.trim()" class="h-11 w-full justify-center text-base">{{ $t("signin.setup.turnOn") }}</Button>
        <Button v-else-if="error" variant="secondary" size="md" class="w-full justify-center" @click="start">{{ $t("app.common.tryAgain") }}</Button>
        <p v-else class="text-sm text-muted" role="status">{{ $t("signin.setup.making") }}</p>
      </form>
      <Button variant="ghost" size="sm" class="mt-4 w-full justify-center" @click="signOut">{{ $t("app.common.signOut") }}</Button>
    </template>
  </SignInFrame>
</template>
