<script setup lang="ts">
import { Button, Dialog, ErrorText } from "@flawtrail/ui";
import { useEventListener, useIntervalFn } from "@vueuse/core";
import { minutesAndSeconds, sessionNotice, type SessionLeft } from "~/utils/session-end";

// Says that somebody will be signed out, while there is time to do something about it. After a
// while without anything one press keeps them signed in. The longest a session can last is only said.
// A demo that resets signs everybody out. The bar at the top says when, so this only says that it has.

const { me, signOut } = useMe();
const says = ref<"idle" | "end" | "over" | null>(null);
const open = computed({ get: () => !!says.value, set: (now) => !now && close() });
/** The end was said once, and they closed it. */
let known = false;
const busy = ref(false);
const error = ref("");

// ── When ──
let timer: ReturnType<typeof setTimeout> | undefined;
let due = 0;
/** The reset of a demo can take a moment. */
const RESETTING_MS = 20_000;
const reset = () => (me.value?.demo ? Math.max(0, Date.parse(me.value.demo.resets) - Date.now()) + RESETTING_MS : Infinity);
function wait(again: number) {
  const ms = Math.min(again, reset());
  clearTimeout(timer);
  due = Date.now() + ms;
  timer = setTimeout(look, Math.max(ms, 1_000));
}
/** Asks the server, which knows what they did in other tabs. */
async function look() {
  try {
    tell(await $fetch<SessionLeft>("/api/auth/session"));
  } catch (e) {
    if ((e as { statusCode?: number }).statusCode === 401) say("over");
    else wait(30_000);
  }
}
function tell(session: SessionLeft) {
  const notice = sessionNotice(session);
  ends.value = Date.now() + notice.left;
  now.value = Date.now();
  if (notice.says !== "end") known = false;
  say(notice.says === "end" && known ? null : notice.says);
  wait(notice.again);
}
onMounted(() => watch(() => me.value?.session, (session) => session && wait(sessionNotice(session).again), { immediate: true }));
onBeforeUnmount(() => clearTimeout(timer));
// A computer that slept doesn't count the time.
useEventListener(import.meta.client ? document : null, "visibilitychange", () => document.visibilityState === "visible" && Date.now() > due && void look());

// ── What ──
const ends = ref(0);
const now = ref(0);
useIntervalFn(() => says.value && (now.value = Date.now()), 1_000);
const left = computed(() => minutesAndSeconds(ends.value - now.value));
/** As it was when it was said: a text that changes every second would be read out again and again. */
const minutes = ref(0);
function say(what: typeof says.value) {
  if (what === says.value) return;
  error.value = "";
  minutes.value = Math.max(1, Math.round((ends.value - Date.now()) / 60_000));
  says.value = what;
}

/** Whoever closes it is there, so that keeps them signed in too. */
function close() {
  if (says.value === "idle") return void stay();
  if (says.value === "end") known = true;
  says.value = null;
}
async function stay() {
  busy.value = true;
  error.value = "";
  try {
    tell(await $fetch<SessionLeft>("/api/auth/session", { method: "POST" }));
  } catch (e) {
    if ((e as { statusCode?: number }).statusCode === 401) say("over");
    else error.value = $t("app.session.failed");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog
    v-model:open="open"
    size="sm"
    stay
    hide-close
    :title="says === 'idle' ? $t('app.session.idle') : says === 'end' ? $t('app.session.end') : me?.demo ? $t('app.demo.over') : $t('app.session.over')"
    :description="says === 'idle' ? $t('app.session.idleAbout', { count: minutes }) : says === 'end' ? $t('app.session.endAbout', { count: minutes }) : undefined"
  >
    <!-- Whoever is writing when it opens doesn't press a button with the next space, unless it keeps them signed in. -->
    <div tabindex="-1" :data-autofocus="says === 'idle' ? undefined : ''" class="flex flex-col gap-3 text-sm text-ink-2 outline-none">
      <p v-if="says === 'over'" role="alert">{{ me?.demo ? $t("app.demo.overAbout") : $t("app.session.overAbout") }}</p>
      <template v-else>
        <p v-if="says === 'end'">{{ $t("app.session.saved") }}</p>
        <p>{{ $t("app.session.timeLeft") }} <span role="timer" class="font-semibold tabular-nums text-ink">{{ left }}</span></p>
        <ErrorText v-if="error">{{ error }}</ErrorText>
      </template>
    </div>
    <template #footer>
      <template v-if="says === 'idle'">
        <Button variant="ghost" @click="signOut">{{ $t("app.common.signOut") }}</Button>
        <Button variant="primary" :loading="busy" data-autofocus @click="stay">{{ $t("app.session.stay") }}</Button>
      </template>
      <Button v-else-if="says === 'end'" variant="primary" @click="close">{{ $t("app.session.ok") }}</Button>
      <Button v-else variant="primary" @click="signInAgain">{{ me?.demo ? $t("app.demo.choose") : $t("signin.login.title") }}</Button>
    </template>
  </Dialog>
</template>
