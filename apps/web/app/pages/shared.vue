<script setup lang="ts">
import { Button, ErrorText, Notice, Spinner, TextField } from "@flawtrail/ui";
import { useEventListener } from "@vueuse/core";

// A delivered report by link, for somebody without an account. What says which one
// stands after the # of the address. Browsers keep that to themselves, so it is in no
// log, and a chat program that looks at the address for a preview gets this page and
// nothing else.

definePageMeta({ layout: "bare" });
useHead({ title: "Shared report", meta: [{ name: "robots", content: "noindex, nofollow, noarchive" }, { name: "referrer", content: "no-referrer" }] });
const { brand } = useBrand();
const from = computed(() => brand.value.name);

const token = ref("");
const state = ref<"looking" | "failed" | "gone" | "asks" | "done">("looking");
const facts = ref<{ until: string; pdfPassword: boolean } | null>(null);
const password = ref("");
const error = ref("");
const busy = ref(false);

async function look() {
  error.value = "";
  state.value = "looking";
  token.value = window.location.hash.slice(1);
  if (!/^[\w-]{43}$/.test(token.value)) return void (state.value = "gone");
  try {
    const r = await $fetch<{ works: false } | { works: true; until: string; pdfPassword: boolean }>("/api/shared/look", { method: "POST", body: { token: token.value } });
    facts.value = r.works ? r : null;
    state.value = r.works ? "asks" : "gone";
  } catch (e) {
    error.value = errorMessage(e, "The link couldn't be checked. Check your connection and try again.");
    state.value = "failed";
  }
}
onMounted(look);
// Another link opened in the same tab changes only what is after the #.
useEventListener("hashchange", () => {
  password.value = "";
  void look();
});

async function get() {
  if (busy.value || !password.value.trim()) return;
  error.value = "";
  busy.value = true;
  try {
    await downloadFrom("/api/shared/open", { token: token.value, password: password.value });
    state.value = "done";
  } catch (e) {
    // It ended while this page was open.
    if ((e as { statusCode?: number }).statusCode === 404) state.value = "gone";
    else error.value = errorMessage(e, "The report couldn't be downloaded. Check your connection and try again.");
  } finally {
    busy.value = false;
  }
}

const said = computed(() => {
  switch (state.value) {
    case "gone":
      return { title: "This link doesn't work", text: "It has expired or been revoked, or part of the link is missing. Ask the sender for a new one." };
    case "done":
      return { title: "Downloading the report", text: "The PDF is saved to your downloads folder." };
    default:
      return { title: "A report has been shared with you", text: from.value ? `${from.value} shared a pentest report with you.` : "Somebody shared a pentest report with you." };
  }
});
</script>

<template>
  <SignInFrame :title="said.title" :description="said.text" guest>
    <!-- Text only: a browser that runs JavaScript reads tags in here as text, and Vue would find something else than it left. -->
    <noscript class="text-sm text-ink-2">Turn on JavaScript in your browser to open the report.</noscript>
    <div v-if="state === 'looking'" class="grid place-items-center py-10"><Spinner :size="18" /></div>
    <div v-else-if="state === 'failed'" class="mt-6 flex flex-col gap-4">
      <ErrorText>{{ error }}</ErrorText>
      <Button variant="secondary" size="md" class="w-full justify-center" @click="look">Try again</Button>
    </div>
    <template v-else-if="facts && (state === 'asks' || state === 'done')">
      <form v-if="state === 'asks'" class="mt-6 flex flex-col gap-4" @submit.prevent="get">
        <!-- Not hidden: people type it from a text message, or while somebody reads it to them. -->
        <TextField v-model="password" label="Link password" name="link-password" autocomplete="off" autofocus required input-class="font-mono" help="Sent to you separately from the link. If you don't have it, ask the sender." />
        <ErrorText v-if="error">{{ error }}</ErrorText>
        <Button type="submit" variant="primary" size="md" icon="file-down" :loading="busy" class="h-11 w-full justify-center text-base">Download report</Button>
      </form>
      <div v-else class="mt-6 flex flex-col gap-4">
        <ErrorText v-if="error">{{ error }}</ErrorText>
        <Button variant="secondary" size="md" icon="file-down" :loading="busy" class="w-full justify-center" @click="get">Download again</Button>
      </div>
      <Notice v-if="facts.pdfPassword" icon="lock" class="mt-4">The PDF has its own password, which is different from the link password. The sender has both.</Notice>
      <p class="mt-5 text-xs leading-relaxed text-muted">The link expires {{ formatDate(facts.until, { day: "numeric", month: "long", year: "numeric" }) }}. The sender can see when it is used.</p>
    </template>
  </SignInFrame>
</template>
