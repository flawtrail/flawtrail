<script setup lang="ts">
import type { InternalApi } from "nitropack/types";

// AI agents and scanners: machine accounts that work through the REST API or
// MCP, with a bearer token or because somebody signed in from an app. What they submit lands in triage for a person to
// accept; every call is in the audit log under the agent and its token.

useHead({ title: "Agents and tokens" });

type Agent = InternalApi["/api/agents"]["get"][number];
type Token = Agent["tokens"][number];

const [{ data: agents, refresh }, { data: connected, refresh: refreshConnected }] = await Promise.all([useFetch("/api/agents", { default: (): Agent[] => [] }), useFetch("/api/agents/connections")]);
// Only for the dialogs, so nobody waits for it to see the page.
const { data: options, refresh: refreshOptions } = useFetch("/api/agents/options", { lazy: true, server: false });
// Signing in from an app works at the address the server knows as its own.
const origin = useRuntimeConfig().public.origin.replace(/\/+$/, "") || useRequestURL().origin;
const ownerOptions = computed(() => (options.value?.people ?? []).map((p) => ({ label: p.name, value: p.id, description: p.title || undefined })));

const showInactive = ref(false);
const inactive = computed(() => agents.value.filter((a) => !a.isActive).length);
const rows = computed(() => agents.value.filter((a) => showInactive.value || a.isActive));
const activeTokens = (a: Agent) => a.tokens.filter((t) => t.active);

// ── A token, with an agent when there is none yet ──
const making = ref(false);
const makingFor = ref<Agent | null>(null);
function makeToken(a: Agent | null) {
  makingFor.value = a;
  making.value = true;
}
const madeOne = () => Promise.all([refresh(), refreshOptions()]);

// ── Detail ──
const selectedId = ref<string | null>(null);
const selected = computed(() => agents.value.find((a) => a.id === selectedId.value) ?? null);
const sheetOpen = computed({ get: () => !!selected.value, set: (v) => !v && (selectedId.value = null) });
const edit = reactive({ name: "", description: "", ownerId: "" });
watch(selected, (a) => a && Object.assign(edit, { name: a.name, description: a.description, ownerId: a.owner?.id ?? "" }), { immediate: true });
const editDirty = computed(() => !!selected.value && (edit.name.trim() !== selected.value.name || edit.description.trim() !== selected.value.description || edit.ownerId !== (selected.value.owner?.id ?? "")));
async function saveEdit() {
  const a = selected.value!;
  await api(`/api/agents/${a.id}`, { method: "PATCH", body: { name: edit.name.trim(), description: edit.description.trim(), ownerId: edit.ownerId || null } });
  toast.success(`Saved ${edit.name.trim()}`);
  await refresh();
}
async function setActive(a: Agent, isActive: boolean) {
  await api(`/api/agents/${a.id}`, { method: "PATCH", body: { isActive } });
  toast.success(isActive ? `${a.name} is on` : `${a.name} is off`, { description: isActive ? "Its unrevoked tokens and connections work again." : "It stops working at once. Its findings and notes stay." });
  await Promise.all([refresh(), refreshConnected()]);
}

// ── Connected apps ──
async function letEverybody(everybody: boolean) {
  await api("/api/agents/connections", { method: "PATCH", body: { everybody } });
  await refreshConnected();
  toast.success(everybody ? "Everybody who writes findings can connect apps" : "Only people who manage agents can connect apps");
}

// ── Tokens ──
async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error("Couldn't copy", { description: "Select the text and copy it by hand." });
  }
}

const revoking = ref<{ agent: Agent; token: Token } | null>(null);
const revokeOpen = computed({ get: () => !!revoking.value, set: (v) => !v && (revoking.value = null) });
async function revoke() {
  const { agent, token } = revoking.value!;
  await api(`/api/agents/tokens/${token.id}`, { method: "DELETE" });
  revoking.value = null;
  toast.success(`Revoked ${token.name}`, { description: `${agent.name} can no longer use it.` });
  await refresh();
}
const day = (iso: string) => formatDate(iso, { day: "numeric", month: "short", year: "numeric" });
const tokenFacts = (t: Token) =>
  [
    t.revokedAt ? `Revoked ${timeAgo(t.revokedAt)}` : t.expiresAt ? `${t.active ? "Ends" : "Ended"} ${day(t.expiresAt)}` : "Never ends",
    t.lastUsedAt ? `last used ${timeAgo(t.lastUsedAt)}${t.lastUsedIp ? ` from ${t.lastUsedIp}` : ""}` : "never used",
  ].join(", ");
/** Where it works. The agent has to be on the team as well. */
function tokenReach(a: Agent, t: Token): string {
  if (t.everywhere) return $t("settings.tokens.everywhere");
  const codes = a.engagements.filter((e) => t.engagementIds.includes(e.id)).map((e) => e.code);
  return codes.length ? $t("settings.tokens.onlyIn", { where: formatList(codes) }) : $t(t.rights.includes("engagements") ? "settings.tokens.onlyOwn" : "settings.tokens.nowhere");
}
/** It may make engagements, and nobody could lead them. */
const cantLead = (a: Agent, t: Token) => t.active && t.rights.includes("engagements") && !a.owner?.plans;
</script>

<template>
  <AppPage title="Agents and tokens" description="AI agents and scanners that test alongside your team, only on engagements they're added to. They come in with a token, or somebody signs in from an app.">
    <template #actions>
        <Button variant="primary" icon="plus" @click="makeToken(null)">New agent</Button>
    </template>

    <section class="mb-8 grid gap-x-10 gap-y-4 border-y border-line py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div class="flex flex-col gap-2 text-sm text-ink-2">
        <p class="flex items-start gap-2"><Icon name="inbox" :size="15" class="mt-0.5 shrink-0 text-muted" />Findings an agent submits arrive in the engagement's triage. A person accepts, merges or dismisses each one before it can reach a report.</p>
        <p class="flex items-start gap-2"><Icon name="scroll-text" :size="15" class="mt-0.5 shrink-0 text-muted" />What an agent hands in or changes is in the audit log, under its name and the token or app it used.</p>
        <p class="flex items-start gap-2"><Icon name="users" :size="15" class="mt-0.5 shrink-0 text-muted" /><span>An agent reaches an engagement only once it's on the team. You choose that when you make its token, or later in the settings of the engagement. What it finds without knowing where it belongs, it can send to the <NuxtLink to="/inbox" class="text-accent hover:underline">inbox</NuxtLink>.</span></p>
      </div>
      <dl class="flex flex-col gap-2 text-sm">
        <div>
          <dt class="text-xs text-muted">MCP endpoint (Streamable HTTP)</dt>
          <dd class="flex items-center gap-1">
            <code class="min-w-0 truncate font-mono text-xs text-ink">{{ origin }}/api/mcp</code>
            <Button size="xs" variant="ghost" square icon="copy" aria-label="Copy MCP endpoint" @click="copy(`${origin}/api/mcp`, 'Endpoint')" />
          </dd>
        </div>
        <div>
          <dt class="text-xs text-muted">REST API</dt>
          <dd class="flex items-center gap-1">
            <code class="min-w-0 truncate font-mono text-xs text-ink">{{ origin }}/api/v1</code>
            <Button size="xs" variant="ghost" square icon="copy" aria-label="Copy REST endpoint" @click="copy(`${origin}/api/v1`, 'Endpoint')" />
          </dd>
        </div>
        <p class="text-xs text-muted">Both take <code class="font-mono">Authorization: Bearer &lt;token&gt;</code>. An app can also sign in without one.</p>
      </dl>
    </section>

    <div class="mb-3 flex items-center gap-2">
      <h2 class="text-sm font-semibold text-ink">Agents</h2>
      <span class="text-xs tabular-nums text-muted">{{ rows.length }}</span>
      <Switch v-if="inactive" v-model="showInactive" :label="`Show switched off (${inactive})`" class="ml-auto" />
    </div>

    <table v-if="rows.length" class="sk-table sk-directory table-fixed">
      <thead>
        <tr>
          <th>Agent</th>
          <th class="hidden w-40 @[31rem]/page:table-cell">Looked after by</th>
          <th class="hidden w-28 text-right @[54rem]/page:table-cell">Engagements</th>
          <th class="hidden w-28 text-right @[66rem]/page:table-cell">Submitted</th>
          <th class="w-28 text-right">Tokens</th>
          <th class="hidden w-28 text-right @[40rem]/page:table-cell">Last active</th>
          <th class="w-13 @[54rem]/page:w-32"><span class="sr-only">New token</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="a in rows" :key="a.id" data-href tabindex="0" :class="['focus-visible:bg-hover focus-visible:outline-none', !a.isActive && 'opacity-55']" @click="selectedId = a.id" @keydown.enter="selectedId = a.id">
          <td class="py-2">
            <div class="flex min-w-0 items-center gap-3">
              <PersonAvatar :person="{ name: a.name, kind: 'agent' }" :size="26" />
              <div class="min-w-0">
                <p class="flex flex-wrap items-center gap-1 font-medium text-ink [overflow-wrap:anywhere]">
                  {{ a.name }}
                  <Badge v-if="!a.isActive" tone="muted">Off</Badge>
                </p>
                <p class="line-clamp-2 text-xs text-muted [overflow-wrap:anywhere]" :title="a.description || undefined">{{ a.description || "No description" }}</p>
              </div>
            </div>
          </td>
          <td class="hidden @[31rem]/page:table-cell"><PersonCard v-if="a.owner" :person="a.owner" @click.stop /><span v-else class="text-faint">—</span></td>
          <td class="hidden text-right @[54rem]/page:table-cell">
            <Tooltip v-if="a.engagements.length" :content="a.engagements.map((e) => e.code).join(', ')">
              <span class="tabular-nums text-ink-2">{{ a.engagements.length }}</span>
            </Tooltip>
            <span v-else class="text-xs text-faint">None yet</span>
          </td>
          <td class="hidden text-right text-xs tabular-nums text-muted @[66rem]/page:table-cell">{{ plural(a.findingsSubmitted, "finding") }}</td>
          <td class="text-right">
            <span v-if="a.connectedApp" class="text-xs text-muted">Connected app</span>
            <span v-else-if="activeTokens(a).length" class="text-xs tabular-nums text-ink-2">{{ activeTokens(a).length }} active</span>
            <span v-else class="text-xs text-warning">No active token</span>
          </td>
          <td class="hidden text-right text-xs tabular-nums text-muted @[40rem]/page:table-cell">{{ a.lastActiveAt ? timeAgo(a.lastActiveAt) : "Never" }}</td>
          <td class="text-right">
            <Button v-if="a.isActive && !a.connectedApp" size="xs" variant="secondary" icon="key-round" :aria-label="`New token for ${a.name}`" class="max-w-full" @click.stop="makeToken(a)" @keydown.enter.stop><span class="hidden @[54rem]/page:inline">{{ $t("settings.tokens.newToken") }}</span></Button>
          </td>
        </tr>
      </tbody>
    </table>
    <EmptyState v-else icon="bot" title="No agents yet" description="Create an agent for each AI tester or scanner, so its work is labelled and every call can be traced to it." compact>
      <Button variant="primary" icon="plus" @click="makeToken(null)">New agent</Button>
    </EmptyState>

    <section v-if="connected" class="mt-10">
      <div class="mb-3 flex items-center gap-2">
        <h2 class="text-sm font-semibold text-ink">Connected apps</h2>
        <span class="text-xs tabular-nums text-muted">{{ connected.items.length }}</span>
      </div>
      <div class="flex flex-col gap-4">
        <p class="max-w-3xl text-sm text-ink-2">An app such as Claude Code can sign in instead of using a token. Whoever connects it chooses the engagements. It works as an agent of its own, unless they let a tool they work in write in their name, and never reaches more than they do.</p>
        <Switch
          :model-value="connected.everybody"
          class="[&>span]:max-w-3xl"
          label="Everybody who writes findings can connect an app"
          help="Otherwise only people who manage agents. What an app reads goes to whoever runs it. Turning this off stops the apps of everybody else at once."
          @update:model-value="letEverybody"
        />
        <ConnectedApps :apps="connected.items" :address="connected.address" everybody @changed="refreshConnected()" />
      </div>
    </section>

    <TokenDialog v-model:open="making" :agent="makingFor" :options="options ?? null" :origin="origin" @made="madeOne" />

    <!-- Detail -->
    <Sheet v-model:open="sheetOpen" :title="selected?.name" width-class="w-[min(94vw,560px)]">
      <div v-if="selected" class="flex flex-col gap-6 px-5 py-5">
        <form class="flex flex-col gap-4" @submit.prevent="saveEdit">
          <TextField v-model="edit.name" label="Name" />
          <TextArea v-model="edit.description" label="What it does" :rows="2" />
          <Select v-model="edit.ownerId" label="Looked after by" :options="ownerOptions" />
          <div class="flex justify-end">
            <Button type="submit" variant="primary" size="sm" :disabled="!editDirty || !edit.name.trim()">Save</Button>
          </div>
        </form>

        <section v-if="selected.connectedApp">
          <h3 class="mb-2 text-sm font-semibold text-ink">Tokens</h3>
          <p class="text-sm text-muted">None. It belongs to an app that {{ selected.owner?.name ?? "somebody" }} connected by signing in. You can end that under Connected apps.</p>
        </section>
        <section v-else>
          <div class="mb-2 flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-ink">Tokens</h3>
            <Button size="sm" variant="secondary" icon="key-round" :disabled="!selected.isActive" @click="makeToken(selected)">{{ $t("settings.tokens.newToken") }}</Button>
          </div>
          <ul v-if="selected.tokens.length" class="divide-y divide-line border-y border-line">
            <li v-for="t in selected.tokens" :key="t.id" class="flex items-start gap-3 py-2.5">
              <div :class="['min-w-0 flex-1 [overflow-wrap:anywhere]', !t.active && 'opacity-60']">
                <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
                  {{ t.name }} <span class="font-mono text-xs text-muted">{{ t.prefix }}…</span>
                  <Badge v-if="t.revokedAt" tone="muted">Revoked</Badge>
                  <Badge v-else-if="!t.active" tone="danger">Expired</Badge>
                </p>
                <p class="mt-0.5 text-sm text-ink-2">May {{ rightsInWords(t.rights) }}. {{ tokenReach(selected, t) }}.</p>
                <p class="mt-0.5 text-xs text-muted">{{ tokenFacts(t) }}</p>
                <p v-if="cantLead(selected, t)" class="mt-0.5 text-xs text-warning">It can't make engagements now: {{ selected.owner ? `${selected.owner.name} can't plan any.` : "nobody looks after the agent." }} Choose somebody who can above.</p>
              </div>
              <Button v-if="!t.revokedAt" size="xs" variant="ghost" :aria-label="`Revoke ${t.name}`" @click="revoking = { agent: selected, token: t }">Revoke</Button>
            </li>
          </ul>
          <p v-else class="text-sm text-muted">No tokens yet. The agent needs one to come in.</p>
        </section>

        <section>
          <h3 class="mb-2 text-sm font-semibold text-ink">Engagements</h3>
          <ul v-if="selected.engagements.length" class="divide-y divide-line border-y border-line">
            <li v-for="e in selected.engagements" :key="e.id">
              <NuxtLink :to="`/engagements/${e.id}`" class="flex items-center gap-3 py-2 text-sm hover:bg-hover">
                <RefTag :value="e.code" />
                <span class="min-w-0 flex-1 truncate text-ink">{{ e.title }}</span>
                <EngagementStatusBadge :status="e.status" />
              </NuxtLink>
            </li>
          </ul>
          <p v-if="selected.beyond" class="mt-2 text-sm text-muted">It is also on {{ plural(selected.beyond, "engagement") }} that you can't open. You choose where a token you make works.</p>
          <p v-else-if="!selected.engagements.length" class="text-sm text-muted">Not on any engagement. Choose some when you make a token, or add it to a team in the settings of an engagement.</p>
          <p class="mt-2 text-xs text-muted">{{ plural(selected.findingsSubmitted, "finding") }} submitted. Created {{ fullDate(selected.createdAt) }}.</p>
        </section>

        <section class="flex flex-col items-start gap-2 border-t border-line pt-5">
          <template v-if="selected.isActive">
            <Button variant="ghost" icon="power" class="text-danger" @click="setActive(selected, false)">Switch off</Button>
            <p class="text-xs text-muted">It stops working at once. What it submitted stays.</p>
          </template>
          <Button v-else variant="secondary" icon="power" @click="setActive(selected, true)">Switch on</Button>
        </section>
      </div>
    </Sheet>

    <!-- Revoke -->
    <Dialog v-model:open="revokeOpen" title="Revoke token" size="sm">
      <p class="text-sm text-ink-2">Revoke “{{ revoking?.token.name }}”? {{ revoking?.agent.name }} can no longer use it, and this can't be undone.</p>
      <template #footer>
        <Button variant="ghost" @click="revoking = null">Cancel</Button>
        <Button variant="danger" @click="revoke">Revoke</Button>
      </template>
    </Dialog>
  </AppPage>
</template>
