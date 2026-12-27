<script setup lang="ts">
// AI agents and scanners: machine accounts that work through the REST API or
// MCP, with a bearer token or because somebody signed in from an app. What they submit lands in triage for a person to
// accept; every call is in the audit log under the agent and its token.

useHead({ title: "Agents and tokens" });

interface Token {
  id: string;
  name: string;
  prefix: string;
  scope: "read" | "write";
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  active: boolean;
}
interface Agent {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  connectedApp: boolean;
  owner: { id: string; name: string } | null;
  createdAt: string;
  lastActiveAt: string | null;
  findingsSubmitted: number;
  tokens: Token[];
  engagements: { id: string; code: string; title: string; status: string; role: string }[];
  /** How many more it is on that I can't open. */
  beyond: number;
}

const [{ data: agents, refresh }, { data: people }, { data: connected, refresh: refreshConnected }] = await Promise.all([
  useFetch<Agent[]>("/api/agents", { default: () => [] }),
  useFetch<{ items: { id: string; name: string; title: string }[] }>("/api/people", { default: () => ({ items: [] }) }),
  useFetch("/api/agents/connections"),
]);
const { user: me } = useMe();
// Signing in from an app works at the address the server knows as its own.
const origin = useRuntimeConfig().public.origin.replace(/\/+$/, "") || useRequestURL().origin;
const ownerOptions = computed(() => people.value.items.map((p) => ({ label: p.name, value: p.id, description: p.title || undefined })));

const showInactive = ref(false);
const inactive = computed(() => agents.value.filter((a) => !a.isActive).length);
const rows = computed(() => agents.value.filter((a) => showInactive.value || a.isActive));
const activeTokens = (a: Agent) => a.tokens.filter((t) => t.active);

// ── Create ──
const creating = ref(false);
const draft = reactive({ name: "", description: "", ownerId: "" });
function startCreate() {
  Object.assign(draft, { name: "", description: "", ownerId: me.value?.id ?? "" });
  creating.value = true;
}
const busy = ref(false);
async function create() {
  if (!draft.name.trim()) return;
  busy.value = true;
  try {
    const a = await api<{ id: string }>("/api/agents", { method: "POST", body: { name: draft.name.trim(), description: draft.description.trim(), ownerId: draft.ownerId || null } });
    creating.value = false;
    await refresh();
    selectedId.value = a.id;
    toast.success(`Created ${draft.name.trim()}`, { description: "Issue it a token, then add it to an engagement's team." });
  } finally {
    busy.value = false;
  }
}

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
const issuing = ref<Agent | null>(null);
const issueOpen = computed({ get: () => !!issuing.value, set: (v) => !v && closeIssue() });
const tokenForm = reactive({ name: "", scope: "write" as "read" | "write", expires: "90" });
const issued = ref<{ secret: string; name: string; prefix: string; scope: string; expiresAt: string | null } | null>(null);
function startIssue(a: Agent) {
  Object.assign(tokenForm, { name: a.tokens.length ? `${a.name} ${a.tokens.length + 1}` : "Default", scope: "write", expires: "90" });
  issued.value = null;
  issuing.value = a;
}
async function issue() {
  const a = issuing.value!;
  const r = await api<{ secret: string; name: string; prefix: string; scope: string; expiresAt: string | null }>(`/api/agents/${a.id}/tokens`, {
    method: "POST",
    body: { name: tokenForm.name.trim(), scope: tokenForm.scope, ...(tokenForm.expires !== "never" ? { expiresInDays: Number(tokenForm.expires) } : {}) },
  });
  issued.value = r;
  await refresh();
}
function closeIssue() {
  // The secret is dropped from memory as soon as the dialog closes.
  issued.value = null;
  issuing.value = null;
}
const mcpConfig = computed(() =>
  issued.value ? JSON.stringify({ mcpServers: { flawtrail: { type: "http", url: `${origin}/api/mcp`, headers: { Authorization: `Bearer ${issued.value.secret}` } } } }, null, 2) : "",
);
const curlExample = computed(() => (issued.value ? `curl -H "Authorization: Bearer ${issued.value.secret}" ${origin}/api/v1/me` : ""));
const snippet = ref<"mcp" | "curl">("mcp");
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
function tokenState(t: Token): { label: string; tone: "success" | "muted" | "danger" } {
  if (t.revokedAt) return { label: "Revoked", tone: "muted" };
  if (!t.active) return { label: "Expired", tone: "danger" };
  return { label: t.scope === "write" ? "Read and submit" : "Read only", tone: "success" };
}
const EXPIRY = [
  { label: "30 days", value: "30" },
  { label: "90 days", value: "90" },
  { label: "1 year", value: "365" },
  { label: "Never", value: "never" },
];
</script>

<template>
  <PageBody width="xl">
    <PageHeader title="Agents and tokens" description="AI agents and scanners that test alongside your team, only on engagements they're added to. They come in with a token, or somebody signs in from an app.">
      <Button variant="primary" icon="plus" @click="startCreate">New agent</Button>
    </PageHeader>

    <section class="mb-8 grid gap-x-10 gap-y-4 border-y border-line py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div class="flex flex-col gap-2 text-sm text-ink-2">
        <p class="flex items-start gap-2"><Icon name="inbox" :size="15" class="mt-0.5 shrink-0 text-muted" />Findings an agent submits arrive in the engagement's triage. A person accepts, merges or dismisses each one before it can reach a report.</p>
        <p class="flex items-start gap-2"><Icon name="scroll-text" :size="15" class="mt-0.5 shrink-0 text-muted" />What an agent hands in or changes is in the audit log, under its name and the token or app it used.</p>
        <p class="flex items-start gap-2"><Icon name="users" :size="15" class="mt-0.5 shrink-0 text-muted" /><span>An agent reaches an engagement only once it's on the team. Add it under the engagement's settings. What it finds without knowing where it belongs, it can send to the <NuxtLink to="/inbox" class="text-accent hover:underline">inbox</NuxtLink>.</span></p>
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
          <th class="hidden w-28 text-right @[54rem]/page:table-cell">Submitted</th>
          <th class="w-28 text-right">Tokens</th>
          <th class="hidden w-28 text-right @[40rem]/page:table-cell">Last active</th>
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
          <td class="hidden text-right text-xs tabular-nums text-muted @[54rem]/page:table-cell">{{ plural(a.findingsSubmitted, "finding") }}</td>
          <td class="text-right">
            <span v-if="a.connectedApp" class="text-xs text-muted">Connected app</span>
            <span v-else-if="activeTokens(a).length" class="text-xs tabular-nums text-ink-2">{{ activeTokens(a).length }} active</span>
            <span v-else class="text-xs text-warning">No active token</span>
          </td>
          <td class="hidden text-right text-xs tabular-nums text-muted @[40rem]/page:table-cell">{{ a.lastActiveAt ? timeAgo(a.lastActiveAt) : "Never" }}</td>
        </tr>
      </tbody>
    </table>
    <EmptyState v-else icon="bot" title="No agents yet" description="Create an agent for each AI tester or scanner, so its work is labelled and every call can be traced to it." compact>
      <Button variant="primary" icon="plus" @click="startCreate">New agent</Button>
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

    <!-- Create -->
    <Dialog v-model:open="creating" title="New agent" size="md">
      <form class="flex flex-col gap-4" @submit.prevent="create">
        <TextField v-model="draft.name" label="Name" placeholder="e.g. Recon agent" autofocus required help="Shown on everything it submits." />
        <TextArea v-model="draft.description" label="What it does" :rows="2" placeholder="e.g. Maps the attack surface and runs authenticated API fuzzing." />
        <Select v-model="draft.ownerId" label="Looked after by" :options="ownerOptions" help="The person to ask about this agent's work." />
      </form>
      <template #footer>
        <Button variant="ghost" @click="creating = false">Cancel</Button>
        <Button variant="primary" :loading="busy" :disabled="!draft.name.trim()" @click="create">Create agent</Button>
      </template>
    </Dialog>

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
            <Button size="sm" variant="secondary" icon="key-round" :disabled="!selected.isActive" @click="startIssue(selected)">Issue token</Button>
          </div>
          <table v-if="selected.tokens.length" class="sk-table table-fixed">
            <thead>
              <tr>
                <th>Token</th>
                <th class="w-36">Access</th>
                <th class="w-28 text-right">Last used</th>
                <th class="w-12"><span class="sr-only">Revoke</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in selected.tokens" :key="t.id" :class="!t.active && 'opacity-60'">
                <td class="py-2">
                  <p class="truncate text-ink">{{ t.name }}</p>
                  <p class="text-xs text-muted">
                    <span class="font-mono">{{ t.prefix }}…</span>
                    <template v-if="t.revokedAt"> revoked {{ timeAgo(t.revokedAt) }}</template>
                    <template v-else-if="t.expiresAt"> {{ t.active ? "expires" : "expired" }} {{ formatDate(t.expiresAt, { day: "numeric", month: "short", year: "numeric" }) }}</template>
                    <template v-else> never expires</template>
                  </p>
                </td>
                <td><Badge :tone="tokenState(t).tone">{{ tokenState(t).label }}</Badge></td>
                <td class="text-right text-xs tabular-nums text-muted">
                  <Tooltip v-if="t.lastUsedAt && t.lastUsedIp" :content="`From ${t.lastUsedIp}`">
                    <span>{{ timeAgo(t.lastUsedAt) }}</span>
                  </Tooltip>
                  <span v-else>{{ t.lastUsedAt ? timeAgo(t.lastUsedAt) : "Never" }}</span>
                </td>
                <td class="text-right">
                  <Button v-if="!t.revokedAt" size="xs" variant="ghost" square icon="ban" :aria-label="`Revoke ${t.name}`" @click="revoking = { agent: selected, token: t }" />
                </td>
              </tr>
            </tbody>
          </table>
          <p v-else class="text-sm text-muted">No tokens yet. Issue one to let the agent connect.</p>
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
          <p v-if="selected.beyond" class="mt-2 text-sm text-muted">It is also on {{ plural(selected.beyond, "engagement") }} that you can't open, so somebody who can has to issue its tokens.</p>
          <p v-else-if="!selected.engagements.length" class="text-sm text-muted">Not on any engagement. Add it to a team under the engagement's settings.</p>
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

    <!-- Issue -->
    <Dialog v-model:open="issueOpen" :title="issued ? 'Copy the token now' : `Issue a token for ${issuing?.name ?? ''}`" :size="issued ? 'lg' : 'md'">
      <form v-if="!issued" class="flex flex-col gap-4" @submit.prevent="issue">
        <TextField v-model="tokenForm.name" label="Name" autofocus help="Where it's used, such as the host or pipeline." />
        <Field label="Access">
          <Segmented
            v-model="tokenForm.scope"
            :options="[
              { label: 'Read and submit', value: 'write' },
              { label: 'Read only', value: 'read' },
            ]"
          />
        </Field>
        <p class="-mt-2 text-xs text-muted">{{ tokenForm.scope === "write" ? "Can read its engagements and submit findings, evidence, notes and scan imports to triage." : "Can read its engagements and their findings, nothing more." }}</p>
        <Select v-model="tokenForm.expires" label="Expires after" :options="EXPIRY" :help="tokenForm.expires === 'never' ? 'A token that never expires works until you revoke it.' : undefined" />
      </form>
      <div v-else class="flex flex-col gap-4">
        <p class="flex items-start gap-2 rounded-sm bg-warning-soft px-3 py-2 text-sm text-ink-2">
          <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0 text-warning" />
          This is the only time the token is shown. Store it in the agent's secret store; if it's lost, revoke it and issue a new one.
        </p>
        <Field label="Token">
          <div class="flex items-center gap-1">
            <code class="sk-input flex min-w-0 flex-1 items-center truncate font-mono text-xs select-all">{{ issued.secret }}</code>
            <Button variant="secondary" size="sm" icon="copy" @click="copy(issued.secret, 'Token')">Copy</Button>
          </div>
        </Field>
        <div>
          <div class="mb-2 flex items-center justify-between gap-2">
            <Segmented
              v-model="snippet"
              size="xs"
              :options="[
                { label: 'MCP client', value: 'mcp' },
                { label: 'curl', value: 'curl' },
              ]"
            />
            <Button size="xs" variant="ghost" icon="copy" @click="copy(snippet === 'mcp' ? mcpConfig : curlExample, snippet === 'mcp' ? 'Configuration' : 'Command')">Copy</Button>
          </div>
          <CodeSample class="max-h-56">{{ snippet === "mcp" ? mcpConfig : curlExample }}</CodeSample>
          <p class="mt-1.5 text-xs text-muted">{{ snippet === "mcp" ? "Add this to the MCP client's configuration. The agent gets tools to list engagements, submit findings, add evidence, log notes and import scans." : "Checks the token: it answers with the agent's name and engagements." }}</p>
        </div>
      </div>
      <template #footer>
        <template v-if="!issued">
          <Button variant="ghost" @click="closeIssue">Cancel</Button>
          <Button variant="primary" :disabled="!tokenForm.name.trim()" @click="issue">Issue token</Button>
        </template>
        <Button v-else variant="primary" @click="closeIssue">Done</Button>
      </template>
    </Dialog>

    <!-- Revoke -->
    <Dialog v-model:open="revokeOpen" title="Revoke token" size="sm">
      <p class="text-sm text-ink-2">Revoke “{{ revoking?.token.name }}”? {{ revoking?.agent.name }} can no longer use it, and this can't be undone.</p>
      <template #footer>
        <Button variant="ghost" @click="revoking = null">Cancel</Button>
        <Button variant="danger" @click="revoke">Revoke</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
