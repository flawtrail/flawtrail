<script setup lang="ts">
import { Button, Checkbox, ErrorText, Field, Icon, Notice, Segmented, Select, TextField } from "@flawtrail/ui";
import { useDocumentVisibility, useEventListener, useMounted, useWindowFocus } from "@vueuse/core";

// An app wants to connect to /api/mcp or /api/v1 and sent somebody here. They
// choose what it reaches and press Allow, and the browser takes the answer back
// to the app. Everything the app says about itself is only that: what it says.

definePageMeta({ layout: "bare" });
useHead({ title: "Connect an app" });

const route = useRoute();
const { me, user, can } = useMe();
const { data, error, refresh } = await useFetch("/api/oauth/authorize", { query: route.query });

const ask = computed(() => (data.value?.state === "ask" ? data.value : null));
const app = computed(() => (data.value && data.value.state !== "wrong" ? data.value.app : null));
const orgName = computed(() => me.value?.org?.name || "Flawtrail");

const scope = ref<"read" | "write">(ask.value?.readOnly ? "read" : "write");
// Only a tool that asks for it is offered this, and it is never chosen for them.
const inMyName = ref(false);
const direct = computed(() => !!ask.value?.direct && scope.value === "write" && inMyName.value);

// The broad one is only chosen for them when there is nothing else to choose.
const reach = ref<"all" | "some">(ask.value?.engagements.length ? "some" : "all");
const picked = ref<string[]>([]);
const choose = (id: string, on: boolean) => (picked.value = on ? [...picked.value, id] : picked.value.filter((x) => x !== id));
const find = ref("");
// What is kept away from AI is there to choose only for a tool that somebody works in themselves.
const engagements = computed(() => (ask.value ? [...ask.value.engagements, ...(direct.value ? ask.value.keptAway : [])] : []));
const chosen = computed(() => picked.value.filter((id) => engagements.value.some((e) => e.id === id)));
const shown = computed(() => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  return engagements.value.filter((e) => chosen.value.includes(e.id) || words.every((w) => `${e.code} ${e.title}`.toLowerCase().includes(w)));
});

const keptAway = computed(() => {
  const codes = (ask.value?.keptAway ?? []).map((e) => e.code);
  if (!codes.length) return "";
  const some = codes.length > 5 ? `${codes.slice(0, 4).join(", ")} and ${codes.length - 4} others` : new Intl.ListFormat("en-GB").format(codes);
  return `${some} ${codes.length === 1 ? "is" : "are"} kept away from AI, by the lead or by classification.`;
});

const makesNew = computed(() => ask.value?.resource === "mcp" && reach.value === "all" && scope.value === "write" && can("engagements.manage"));
const days = ref("90");
const DAYS = [
  { label: "After 30 days", value: "30" },
  { label: "After 90 days", value: "90" },
  { label: "After a year", value: "365" },
  { label: "When I end it", value: "never" },
];

// An app stays connected for longer than somebody stays signed in, so whoever
// signed in a while ago says again that it is them.
const needs = ref(ask.value?.needs ?? "");
const password = ref("");

// They can make the first engagement in another tab, and find it here when they come back.
const visible = useDocumentVisibility();
const focused = useWindowFocus();
watch([visible, focused], async () => {
  if (visible.value !== "visible" || !ask.value || engagements.value.length) return;
  await refresh();
  needs.value = ask.value?.needs ?? "";
});

const ready = useMounted();
const busy = ref<"allow" | "refuse" | null>(null);
const problem = ref("");
async function send(answer: "allow" | "refuse") {
  problem.value = "";
  busy.value = answer;
  const request = route.fullPath.slice(route.fullPath.indexOf("?"));
  try {
    const { to } = await $fetch("/api/oauth/authorize", {
      method: "POST",
      body: answer === "allow" ? { answer, request, everywhere: reach.value === "all", engagementIds: reach.value === "all" ? [] : chosen.value, scope: scope.value, direct: direct.value, days: days.value === "never" ? null : Number(days.value), password: password.value } : { answer, request },
    });
    window.location.replace(to);
  } catch (e) {
    const now = (e as { data?: { data?: { needs?: "password" | "sign-in" } } }).data?.data?.needs;
    if (now) needs.value = now;
    problem.value = errorMessage(e, "That didn't work. Try again.");
    busy.value = null;
  }
}
// Back from the app with the browser's button: the page is as it was left.
useEventListener("pageshow", (e: PageTransitionEvent) => e.persisted && (busy.value = null));

async function signInAgain() {
  await $fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  me.value = null;
  await navigateTo(`/login?next=${encodeURIComponent(route.fullPath)}`);
}
</script>

<template>
  <SignInFrame v-if="ask && app" :title="`Connect ${app.name}?`">
    <p class="mt-3 text-sm text-ink-2 [overflow-wrap:anywhere]">
      An app that calls itself <strong class="font-semibold text-ink">{{ app.name }}</strong> wants to work in {{ orgName }}. Nobody has checked that name.
    </p>
    <dl class="mt-5 divide-y divide-line rounded-xl border border-line px-3.5 text-sm">
      <div class="flex items-baseline justify-between gap-4 py-2.5">
        <dt class="shrink-0 text-muted">Goes back to</dt>
        <dd class="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{{ app.address ?? "This computer" }}</dd>
      </div>
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5">
        <dt class="shrink-0 text-muted">Signed in as</dt>
        <dd class="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{{ user?.name }}</dd>
        <dd class="w-full text-right"><button type="button" class="text-xs text-muted underline underline-offset-4 hover:text-ink" @click="signInAgain">Use another account</button></dd>
      </div>
    </dl>
    <Notice class="mt-4">
      <template v-if="app.address">Only go on if you just started this at {{ app.address }}.</template>
      <template v-else>Any program on this computer can ask for this. Only go on if you just started it yourself.</template>
    </Notice>

    <template v-if="needs === 'sign-in'">
      <p class="mt-6 text-sm text-ink-2">You signed in a while ago. An app stays connected after you have signed out, so sign in again to confirm it's you.</p>
      <ErrorText v-if="problem" class="mt-3">{{ problem }}</ErrorText>
      <div class="mt-4 flex flex-col gap-2">
        <Button variant="primary" size="md" :disabled="!ready || !!busy" class="h-11 w-full justify-center text-base" @click="signInAgain">Sign in again</Button>
        <Button variant="secondary" size="md" :loading="busy === 'refuse'" :disabled="!ready || !!busy" class="h-11 w-full justify-center text-base" @click="send('refuse')">Don't allow</Button>
      </div>
    </template>
    <form v-else class="mt-6 flex flex-col gap-5" method="post" @submit.prevent="send('allow')">
      <div class="min-w-0">
        <Field label="What it can reach">
          <Segmented v-model="reach" full :options="[{ label: 'All of Flawtrail', value: 'all' }, { label: 'Only what I choose', value: 'some' }]" />
        </Field>
        <p v-if="reach === 'all'" class="mt-2.5 text-sm text-ink-2">Every engagement you can write in, now and later.</p>
        <template v-else-if="!engagements.length">
          <p class="mt-2.5 text-sm text-ink-2">There is no engagement to choose yet. {{ can("engagements.manage") ? "Make one, and come back to this page." : "Ask the lead of an open one to add you to its team." }}</p>
          <Button v-if="can('engagements.manage')" as="a" href="/engagements?new=1" target="_blank" variant="secondary" size="sm" icon="plus" class="mt-2.5">New engagement</Button>
        </template>
        <TextField v-if="reach === 'some' && engagements.length > 8" v-model="find" icon="search" placeholder="Find an engagement" aria-label="Find an engagement" class="mt-2.5" />
        <div v-if="reach === 'some' && engagements.length" role="group" aria-label="Engagements it can reach" class="mt-2.5 max-h-60 overflow-y-auto rounded-xl border border-line">
          <Checkbox
            v-for="e in shown"
            :key="e.id"
            :model-value="chosen.includes(e.id)"
            :label="e.title"
            :help="e.code"
            class="border-b border-line px-3.5 py-2.5 last:border-b-0"
            @update:model-value="(on) => choose(e.id, on)"
          />
          <p v-if="!shown.length" class="px-3.5 py-3 text-sm text-muted">No engagement matches.</p>
        </div>
        <p v-if="(keptAway && !direct) || (reach === 'some' && engagements.length)" class="mt-1.5 text-xs text-muted">{{ direct ? "" : keptAway }} {{ reach === "some" ? "To add one later, connect the app again." : "" }}</p>
        <Notice v-if="keptAway && direct" tone="warning" class="mt-2.5">{{ keptAway }} An app that writes in your name reaches {{ ask.keptAway.length === 1 ? "it" : "them" }} too. Only allow that when no AI reads along.</Notice>
      </div>
      <div>
        <Field label="What it can do">
          <Segmented v-if="!ask.readOnly" v-model="scope" full :options="[{ label: 'Read and submit', value: 'write' }, { label: 'Read only', value: 'read' }]" />
        </Field>
        <ul class="mt-2.5 flex flex-col gap-1.5 text-sm text-ink-2">
          <li class="flex gap-2"><Icon name="eye" :size="15" class="mt-0.5 shrink-0 text-muted" />It reads the scope, team and findings there, drafts too. That goes to whoever runs the app.</li>
          <li v-if="makesNew" class="flex gap-2"><Icon name="folder-plus" :size="15" class="mt-0.5 shrink-0 text-muted" />It can make new engagements. You lead them, and only people can change them afterwards.</li>
          <li v-if="direct" class="flex gap-2"><Icon name="user-round" :size="15" class="mt-0.5 shrink-0 text-muted" />What it sends has your name on it. The activity also says that it came with this app.</li>
          <li v-else-if="scope === 'write'" class="flex gap-2"><Icon name="inbox" :size="15" class="mt-0.5 shrink-0 text-muted" />What it submits waits in triage until a person accepts it. It works as an agent, not as you.</li>
          <li v-if="scope === 'write' && ask.withTools.length" class="flex gap-2"><Icon name="blocks" :size="15" class="mt-0.5 shrink-0 text-muted" />It can also use what {{ listed(ask.withTools) }} {{ ask.withTools.length === 1 ? "has" : "have" }} for agents. What those would send somewhere else waits until a person says yes.</li>
          <li v-if="scope === 'read'" class="flex gap-2"><Icon name="lock" :size="15" class="mt-0.5 shrink-0 text-muted" />It can't submit or change anything.</li>
        </ul>
        <Checkbox
          v-if="ask.direct && scope === 'write'"
          v-model="inMyName"
          label="Write in my name"
          help="What it sends becomes your own draft, without triage, and it can add evidence to findings you may edit. For a tool you work in yourself. Leave it off for an AI agent."
          class="mt-3 rounded-xl border border-line px-3.5 py-2.5"
        />
      </div>
      <Select v-model="days" label="Ends" :options="DAYS" help="Or earlier, when you end it under Your account or can no longer write in an engagement." />
      <TextField v-if="needs === 'password'" v-model="password" label="Your password" type="password" autocomplete="current-password" help="To confirm it's you. You signed in a while ago, and an app stays connected after you have signed out." />
      <ErrorText v-if="problem">{{ problem }}</ErrorText>
      <div class="flex flex-col gap-2">
        <Button type="submit" variant="primary" size="md" :loading="busy === 'allow'" :disabled="!ready || (reach === 'some' && !chosen.length) || (needs === 'password' && !password) || !!busy" class="h-11 w-full justify-center text-base">Allow</Button>
        <Button variant="secondary" size="md" :loading="busy === 'refuse'" :disabled="!ready || !!busy" class="h-11 w-full justify-center text-base" @click="send('refuse')">Don't allow</Button>
      </div>
      <p v-if="ready && reach === 'some' && !chosen.length && engagements.length" class="-mt-2 text-center text-xs text-muted">Choose at least one engagement to allow it.</p>
    </form>
  </SignInFrame>

  <SignInFrame v-else-if="data?.state === 'may-not'" title="You can't connect apps">
    <p class="mt-3 text-sm text-ink-2 [overflow-wrap:anywhere]">
      An app that calls itself <strong class="font-semibold text-ink">{{ data.app.name }}</strong> wants to connect. In {{ orgName }} only people who manage agents may allow that.
    </p>
    <p class="mt-3 text-sm text-ink-2">
      {{ data.ask.length ? `Ask ${new Intl.ListFormat("en-GB", { type: "disjunction" }).format(data.ask)}.` : "Ask an administrator." }}
      <template v-if="data.writes">They can let everybody who writes findings connect apps, under Settings, Agents and tokens.</template>
    </p>
    <div class="mt-6 flex flex-col gap-2">
      <Button as="a" :href="data.back" variant="secondary" size="md" class="h-11 w-full justify-center text-base">Back to the app</Button>
      <Button variant="ghost" size="sm" class="w-full justify-center" @click="signInAgain">Use another account</Button>
    </div>
  </SignInFrame>

  <SignInFrame v-else title="This app can't connect">
    <p class="mt-3 text-sm text-ink-2 [overflow-wrap:anywhere]" role="alert">{{ data?.state === "wrong" ? data.problem : errorMessage(error, "Something went wrong. Try again.") }}</p>
    <div class="mt-6 flex flex-col gap-2">
      <Button v-if="data?.state === 'wrong' && data.back" as="a" :href="data.back.to" variant="secondary" size="md" class="h-11 w-full justify-center text-base">Back to {{ data.back.address ?? "the app" }}</Button>
      <Button as="a" href="/" variant="ghost" size="sm" class="w-full justify-center">Open Flawtrail</Button>
    </div>
  </SignInFrame>
</template>
