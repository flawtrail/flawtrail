<script setup lang="ts">
import { Button, ErrorText, TextField } from "@flawtrail/ui";

// The second half of signing in with a password: a code from the app, or a
// recovery code when the phone is gone. Like the sign-in page it works as a
// plain form too, so switching between the two is a link.

definePageMeta({ layout: "bare" });
useHead({ title: "Enter your code" });

const route = useRoute();
const { refresh } = useMe();
const next = computed(() => safePath(route.query.next));
const recovery = computed(() => route.query.recovery === "1");
const code = ref("");
const busy = ref(false);
const error = useSaid();
const field = useTemplateRef<{ focus: () => void }>("field");
onMounted(() => field.value?.focus());
watch(recovery, async () => {
  code.value = error.value = "";
  await nextTick();
  field.value?.focus();
});

async function submit() {
  error.value = "";
  busy.value = true;
  const sent = recovery.value;
  try {
    const r = await $fetch<{ recoveryCodesLeft?: number }>("/api/auth/second-step", { method: "POST", body: { code: code.value } });
    await refresh();
    await navigateTo(next.value);
    if (r.recoveryCodesLeft !== undefined) {
      toast.warning(r.recoveryCodesLeft ? `${plural(r.recoveryCodesLeft, "recovery code")} left` : "That was your last recovery code", {
        description: "New phone? Set up your second step again under Your account.",
        duration: 12_000,
      });
    }
  } catch (e) {
    error.value = errorMessage(e, "Couldn't check the code. Try again.");
    if ((e as { statusCode?: number }).statusCode === 401) {
      await refresh();
      useState("said").value = error.value;
      await navigateTo({ path: "/login", query: { next: next.value } });
    }
    // They switched meanwhile: this answer is about the other kind.
    if (recovery.value !== sent) return void (error.value = "");
    code.value = "";
    field.value?.focus();
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <SignInFrame
    :title="recovery ? 'Use a recovery code' : 'Enter your code'"
    :description="recovery ? 'One of the codes you saved when you set up your second step. Each works once.' : 'Your password is right. Now open your authenticator app and type the six digits it shows.'"
  >
    <form class="mt-8 flex flex-col gap-4" method="post" action="/api/auth/second-step" @submit.prevent="submit">
      <input type="hidden" name="next" :value="next" />
      <input v-if="recovery" type="hidden" name="recovery" value="1" />
      <TextField
        :key="recovery ? 'recovery' : 'code'"
        ref="field"
        v-model="code"
        name="code"
        :label="recovery ? 'Recovery code' : 'Code'"
        :autocomplete="recovery ? 'off' : 'one-time-code'"
        :inputmode="recovery ? 'text' : 'numeric'"
        :placeholder="recovery ? 'xxxx-xxxx-xxxx-xxxx' : undefined"
        :maxlength="recovery ? 40 : 10"
        :input-class="recovery ? 'font-mono' : 'font-mono tracking-[0.3em]'"
        required
        autofocus
      />
      <ErrorText v-if="error">{{ error }}</ErrorText>
      <Button type="submit" variant="primary" size="md" :loading="busy" class="mt-2 h-11 w-full justify-center text-base" icon-right="arrow-right">Continue</Button>
    </form>
    <div class="mt-5 flex flex-col items-center gap-2 text-sm">
      <NuxtLink :to="{ path: '/second-step', query: { ...(!recovery && { recovery: '1' }), next } }" replace class="font-medium text-accent hover:underline">{{ recovery ? "Use a code from the app" : "Use a recovery code instead" }}</NuxtLink>
      <NuxtLink :to="{ path: '/login', query: { next } }" class="text-muted hover:text-ink hover:underline">Sign in as someone else</NuxtLink>
    </div>
    <p v-if="recovery" class="mt-6 text-center text-xs text-muted">Lost the codes too? An administrator can remove your second step.</p>
  </SignInFrame>
</template>
