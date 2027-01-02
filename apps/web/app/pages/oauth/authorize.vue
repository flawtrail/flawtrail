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
// Nor is this, whatever the app asks for.
const report = ref(false);
const themes = ref(false);
// The asset inventory: reading it, adding to it, and whose.
const readsInventory = ref(false);
const addsToInventory = ref(false);
const inventory = computed(() => {
  const reads = readsInventory.value && !!ask.value?.inventories.read;
  const adds = addsToInventory.value && !!ask.value?.inventories.add && scope.value === "write";
  return reads && adds ? "both" : reads ? "read" : adds ? "submit" : "";
});
const customers = computed(() => [...(ask.value?.inventories.own ? [{ id: "own", key: "", name: orgName.value }] : []), ...(ask.value?.inventories.customers ?? [])]);
const whose = ref<"all" | "some">("some");
const pickedCustomers = ref<string[]>([]);
const chooseCustomer = (id: string, on: boolean) => (pickedCustomers.value = on ? [...pickedCustomers.value, id] : pickedCustomers.value.filter((x) => x !== id));
const findCustomer = ref("");
const shownCustomers = computed(() => {
  const words = findCustomer.value.toLowerCase().split(/\s+/).filter(Boolean);
  return customers.value.filter((c) => pickedCustomers.value.includes(c.id) || words.every((w) => `${c.name} ${c.key}`.toLowerCase().includes(w)));
});
const inventoryOf = computed(() => (!inventory.value ? [] : customers.value.length === 1 ? customers.value.map((c) => c.id) : whose.value === "all" ? ["*"] : pickedCustomers.value));

/** Themes and the asset inventory belong to no engagement, so an app can be let in to work on those alone. */
const needsNone = computed(() => (scope.value === "write" && themes.value) || !!inventory.value);
const missing = computed(() => (reach.value === "some" && !chosen.value.length && !needsNone.value ? "Select at least one engagement." : inventory.value && !inventoryOf.value.length ? "Select whose asset inventory it opens." : ""));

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
  return `AI is turned off for ${some}, by the lead or by classification.`;
});

const makesNew = computed(() => reach.value === "all" && scope.value === "write" && can("engagements.manage"));
const days = ref("90");
const DAYS = [
  { label: "In 30 days", value: "30" },
  { label: "In 90 days", value: "90" },
  { label: "In a year", value: "365" },
  { label: "Never", value: "never" },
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
      body: answer === "allow" ? { answer, request, everywhere: reach.value === "all", engagementIds: reach.value === "all" ? [] : chosen.value, scope: scope.value, direct: direct.value, report: scope.value === "write" && report.value, themes: scope.value === "write" && themes.value, inventory: inventory.value, inventoryOf: inventoryOf.value, days: days.value === "never" ? null : Number(days.value), password: password.value } : { answer, request },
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
      An app that calls itself <strong class="font-semibold text-ink">{{ app.name }}</strong> wants to work in {{ orgName }}. Flawtrail can't check that name.
    </p>
    <dl class="mt-5 divide-y divide-line rounded-xl border border-line px-3.5 text-sm">
      <div class="flex items-baseline justify-between gap-4 py-2.5">
        <dt class="shrink-0 text-muted">The app runs at</dt>
        <dd class="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{{ app.address ?? "this computer" }}</dd>
      </div>
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5">
        <dt class="shrink-0 text-muted">Signed in as</dt>
        <dd class="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{{ user?.name }}</dd>
        <dd class="w-full text-right"><button type="button" class="text-xs text-muted underline underline-offset-4 hover:text-ink" @click="signInAgain">Use another account</button></dd>
      </div>
    </dl>
    <Notice class="mt-4">
      <template v-if="app.address">Continue only if you just started this at {{ app.address }}.</template>
      <template v-else>Any program on this computer can ask for this. Continue only if you just started it yourself.</template>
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
        <Field label="Engagements">
          <Segmented v-model="reach" full :options="[{ label: 'All engagements', value: 'all' }, { label: 'Selected engagements', value: 'some' }]" />
        </Field>
        <p v-if="reach === 'all'" class="mt-2.5 text-sm text-ink-2">Every engagement you can write in, including new ones.</p>
        <template v-else-if="!engagements.length">
          <p class="mt-2.5 text-sm text-ink-2">There are no open engagements that you can write in. {{ can("engagements.manage") ? "Create one, and come back to this page." : "Ask the lead of an open one to add you to its team." }}</p>
          <Button v-if="can('engagements.manage')" as="a" href="/engagements?new=1" target="_blank" variant="secondary" size="sm" icon="plus" class="mt-2.5">New engagement</Button>
        </template>
        <TextField v-if="reach === 'some' && engagements.length > 8" v-model="find" icon="search" placeholder="Find an engagement" aria-label="Find an engagement" class="mt-2.5" />
        <div v-if="reach === 'some' && engagements.length" role="group" aria-label="Engagements the app can work in" class="mt-2.5 max-h-60 overflow-y-auto rounded-xl border border-line">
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
        <p v-if="(keptAway && !direct) || (reach === 'some' && engagements.length)" class="mt-1.5 text-xs text-muted">{{ direct ? "" : keptAway }} {{ reach === "some" ? "To add more later, connect the app again." : "" }}</p>
        <Notice v-if="keptAway && direct" tone="warning" class="mt-2.5">{{ keptAway }} An app that writes in your name can open {{ ask.keptAway.length === 1 ? "it" : "them" }} too. Only allow that if the app doesn't send data to an AI.</Notice>
      </div>
      <div>
        <Field label="Permissions">
          <Segmented v-if="!ask.readOnly" v-model="scope" full :options="[{ label: 'Read and submit', value: 'write' }, { label: 'Read-only', value: 'read' }]" />
        </Field>
        <ul class="mt-2.5 flex flex-col gap-1.5 text-sm text-ink-2">
          <li class="flex gap-2"><Icon name="eye" :size="15" class="mt-0.5 shrink-0 text-muted" />It can read scope, team and findings, drafts included. Whoever runs the app can see them too.</li>
          <li v-if="makesNew" class="flex gap-2"><Icon name="folder-plus" :size="15" class="mt-0.5 shrink-0 text-muted" />It can create engagements. You become the lead.</li>
          <li v-if="direct" class="flex gap-2"><Icon name="user-round" :size="15" class="mt-0.5 shrink-0 text-muted" />What it submits has your name on it. The audit log also shows that it came through this app.</li>
          <li v-else-if="scope === 'write'" class="flex gap-2"><Icon name="inbox" :size="15" class="mt-0.5 shrink-0 text-muted" />What it submits waits in triage until a person accepts it. It works as an agent, not as you.</li>
          <li v-if="scope === 'write' && ask.withTools.length" class="flex gap-2"><Icon name="blocks" :size="15" class="mt-0.5 shrink-0 text-muted" />It can use the agent tools of {{ listed(ask.withTools) }}. Before anything is sent to another service, a person has to approve it.</li>
          <li v-if="scope === 'read'" class="flex gap-2"><Icon name="lock" :size="15" class="mt-0.5 shrink-0 text-muted" />It can't submit or change anything.</li>
        </ul>
        <div v-if="scope === 'write'" class="mt-3 divide-y divide-line rounded-xl border border-line">
          <Checkbox v-model="report" label="Edit the report" help="It can write in the report until it is delivered, and change findings that others wrote until they go to review. Earlier texts are kept, and you see what it changed." class="px-3.5 py-2.5" />
          <Checkbox v-if="ask.themes" v-model="themes" label="Make and edit report themes" help="All your organisation's report themes, whatever engagements you select. What it changes is a draft until a person publishes it." class="px-3.5 py-2.5" />
          <Checkbox
            v-if="ask.direct"
            v-model="inMyName"
            label="Write in my name"
            help="For a tool you work in yourself, such as Burp Suite. New findings become your drafts instead of waiting in triage. Leave this off for an AI agent."
            class="px-3.5 py-2.5"
          />
        </div>
      </div>
      <div v-if="ask.inventories.read || (ask.inventories.add && scope === 'write')" class="min-w-0">
        <Field label="Asset inventory">
          <div class="divide-y divide-line rounded-xl border border-line">
            <Checkbox v-if="ask.inventories.read" v-model="readsInventory" label="Read the asset inventory" help="Everything you can see there, for the customers you select. Whoever runs the app can see it too." class="px-3.5 py-2.5" />
            <Checkbox v-if="ask.inventories.add && scope === 'write'" v-model="addsToInventory" label="Add to the asset inventory" help="Networks, hosts, domains and services that it found. New ones wait until a person accepts them." class="px-3.5 py-2.5" />
          </div>
        </Field>
        <template v-if="inventory">
          <p v-if="!customers.length" class="mt-2.5 text-sm text-ink-2">There is no asset inventory that you can open.</p>
          <p v-else-if="customers.length === 1" class="mt-2.5 text-sm text-ink-2 [overflow-wrap:anywhere]">It opens the asset inventory of {{ customers[0]!.name }}.</p>
          <template v-else>
            <Segmented v-model="whose" full class="mt-2.5" aria-label="Whose asset inventory" :options="[{ label: 'All customers', value: 'all' }, { label: 'Selected customers', value: 'some' }]" />
            <p v-if="whose === 'all'" class="mt-2.5 text-sm text-ink-2">Every customer you can open, including new ones{{ ask.inventories.own ? `, and ${orgName} itself` : "" }}.</p>
            <template v-else>
              <TextField v-if="customers.length > 8" v-model="findCustomer" icon="search" placeholder="Find a customer" aria-label="Find a customer" class="mt-2.5" />
              <div role="group" aria-label="Customers whose asset inventory the app opens" class="mt-2.5 max-h-60 overflow-y-auto rounded-xl border border-line">
                <Checkbox v-for="c in shownCustomers" :key="c.id" :model-value="pickedCustomers.includes(c.id)" :label="c.name" :help="c.key" class="border-b border-line px-3.5 py-2.5 last:border-b-0" @update:model-value="(on) => chooseCustomer(c.id, on)" />
                <p v-if="!shownCustomers.length" class="px-3.5 py-3 text-sm text-muted">No customer matches.</p>
              </div>
            </template>
          </template>
          <p v-if="inventory === 'submit'" class="mt-1.5 text-xs text-muted">It can only add assets. It can't read the inventory or add screenshots, and isn't told what was there already.</p>
        </template>
      </div>
      <Select v-model="days" label="Expires" :options="DAYS" help="You can disconnect it before that under Your account." />
      <TextField v-if="needs === 'password'" v-model="password" label="Your password" type="password" autocomplete="current-password" help="To confirm it's you. You signed in a while ago, and an app stays connected after you have signed out." />
      <ErrorText v-if="problem">{{ problem }}</ErrorText>
      <div class="flex flex-col gap-2">
        <Button type="submit" variant="primary" size="md" :loading="busy === 'allow'" :disabled="!ready || !!missing || (needs === 'password' && !password) || !!busy" class="h-11 w-full justify-center text-base">Allow</Button>
        <Button variant="secondary" size="md" :loading="busy === 'refuse'" :disabled="!ready || !!busy" class="h-11 w-full justify-center text-base" @click="send('refuse')">Don't allow</Button>
      </div>
      <p v-if="ready && missing && (engagements.length || inventory)" class="-mt-2 text-center text-xs text-muted">{{ missing }}</p>
    </form>
  </SignInFrame>

  <SignInFrame v-else-if="data?.state === 'may-not'" title="You can't connect apps">
    <p class="mt-3 text-sm text-ink-2 [overflow-wrap:anywhere]">
      An app that calls itself <strong class="font-semibold text-ink">{{ data.app.name }}</strong> wants to connect. In {{ orgName }} only people who manage agents can allow that.
    </p>
    <p class="mt-3 text-sm text-ink-2">
      {{ data.ask.length ? `Ask ${new Intl.ListFormat("en-GB", { type: "disjunction" }).format(data.ask)}.` : "Ask an administrator." }}
      <template v-if="data.writes">They can let everybody who writes findings connect apps, under Settings, Agents and API keys.</template>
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
