<script setup lang="ts">
import { Button, ErrorText, TextField } from "@flawtrail/ui";

// Where a one-time password leads: people choose their own before they see
// anything else. The first administrator also says who they are.

definePageMeta({ layout: "bare" });
useHead({ title: $t("signin.newPassword.title") });

const route = useRoute();
const { me, goOn } = useMe();
const first = computed(() => !!me.value?.newPassword?.first);
const form = reactive({ name: "", email: "", next: "", repeat: "" });
const busy = ref(false);
const error = ref("");
// Before the page has loaded its scripts, sending the form would leave it.
const ready = ref(false);
onMounted(() => (ready.value = true));

const tooShort = computed(() => (form.next && form.next.length < 10 ? $t("signin.newPassword.tooShort") : null));
const differs = computed(() => (form.repeat && form.repeat !== form.next ? $t("signin.newPassword.differs") : null));
const complete = computed(() => form.next.length >= 10 && form.next === form.repeat && (!first.value || (!!form.name.trim() && !!form.email.trim())));

async function save() {
  if (!complete.value) return;
  error.value = "";
  busy.value = true;
  try {
    await $fetch("/api/auth/new-password", { method: "POST", body: { next: form.next, ...(first.value && { name: form.name, email: form.email }) } });
    await goOn(safePath(route.query.next));
  } catch (e) {
    error.value = errorMessage(e, $t("signin.newPassword.failed"));
  } finally {
    busy.value = false;
  }
}
async function signOut() {
  await $fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  me.value = null;
  await navigateTo("/login");
}
</script>

<template>
  <SignInFrame
    :title="first ? $t('signin.newPassword.firstTitle') : $t('signin.newPassword.title')"
    :description="first ? $t('signin.newPassword.firstAbout') : $t('signin.newPassword.about')"
  >
    <form class="mt-8 flex flex-col gap-4" method="post" @submit.prevent="save">
      <template v-if="first">
        <TextField v-model="form.name" :label="$t('signin.newPassword.yourName')" autocomplete="name" required autofocus />
        <TextField v-model="form.email" :label="$t('app.common.email')" type="email" autocomplete="username" required :help="$t('signin.newPassword.emailHelp')" />
      </template>
      <!-- So password managers save the new password with the right account. -->
      <input v-else type="text" class="sr-only" autocomplete="username" :value="me?.newPassword?.email" readonly tabindex="-1" aria-hidden="true" />
      <TextField v-model="form.next" :label="$t('app.common.newPassword')" type="password" autocomplete="new-password" required :error="tooShort" :help="tooShort ? undefined : $t('signin.newPassword.length')" />
      <TextField v-model="form.repeat" :label="$t('signin.newPassword.repeat')" type="password" autocomplete="new-password" required :error="differs" />
      <ErrorText v-if="error">{{ error }}</ErrorText>
      <Button type="submit" variant="primary" size="md" :loading="busy" :disabled="!ready || !complete" class="mt-2 h-11 w-full justify-center text-base">{{ $t("signin.newPassword.save") }}</Button>
    </form>
    <Button variant="ghost" size="sm" class="mt-4 w-full justify-center" @click="signOut">{{ $t("app.common.signOut") }}</Button>
  </SignInFrame>
</template>
