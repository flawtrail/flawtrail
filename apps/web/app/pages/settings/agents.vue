<script setup lang="ts">
import type { InternalApi } from "nitropack/types";

// AI agents and scanners: machine accounts that work through the REST API or
// MCP, with an API key or because somebody signed in from an app. What they
// submit waits in triage for a person; every call is in the audit log under the
// agent and its key. Beside them the keys that people made for themselves.

useHead({ title: $t("settings.menu.agents") });

type Agent = InternalApi["/api/agents"]["get"][number];
type Key = Agent["tokens"][number];

const [agentList, keyList, connections] = await Promise.all([
  useFetch("/api/agents", { default: (): Agent[] => [] }),
  useFetch("/api/agents/keys", { default: () => [] }),
  useFetch("/api/agents/connections"),
]);
const { data: agents, refresh } = mustLoad(agentList);
const { data: keys, refresh: refreshKeys } = mustLoad(keyList);
const { data: connected, refresh: refreshConnected } = mustLoad(connections);
// Only for the dialogs, so nobody waits for it to see the page.
const { data: options, refresh: refreshOptions } = useFetch("/api/agents/options", { lazy: true, server: false });
const { can } = useMe();
const origin = useAppOrigin();
const ADDRESSES = [
  { label: $t("settings.agents.mcp"), copy: $t("settings.agents.copyMcp"), address: `${origin}/api/mcp` },
  { label: $t("settings.agents.rest"), copy: $t("settings.agents.copyRest"), address: `${origin}/api/v1` },
];
const ownerOptions = computed(() => (options.value?.people ?? []).map((p) => ({ label: p.name, value: p.id, description: p.title || undefined })));

const showInactive = ref(false);
const inactive = computed(() => agents.value.filter((a) => !a.isActive).length);
const rows = computed(() => agents.value.filter((a) => showInactive.value || a.isActive));
const activeKeys = (a: Agent) => a.tokens.filter((t) => t.active).length;

// ── A new key: of an agent, made with it when there is none yet, or one's own ──
const making = ref(false);
const makingFor = ref<Agent | null>(null);
function makeKey(a: Agent | null) {
  makingFor.value = a;
  making.value = true;
}
const madeOne = () => Promise.all([refresh(), refreshOptions()]);
const makingOwn = ref(false);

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
  toast.success($t("settings.agents.saved", { name: edit.name.trim() }));
  await refresh();
}
async function setActive(a: Agent, isActive: boolean) {
  await api(`/api/agents/${a.id}`, { method: "PATCH", body: { isActive } });
  toast.success($t(isActive ? "settings.agents.isActive" : "settings.agents.isOff", { name: a.name }), { description: $t(isActive ? "settings.agents.isActiveAbout" : "settings.agents.deactivateHelp") });
  await Promise.all([refresh(), refreshConnected()]);
}

// ── Who may let programs in for themselves ──
async function letEverybody(everybody: boolean) {
  await api("/api/agents/connections", { method: "PATCH", body: { everybody } });
  await Promise.all([refreshConnected(), refreshKeys()]);
  toast.success($t(everybody ? "settings.agents.everybody" : "settings.agents.everybodyOff"));
}

// ── The keys of an agent ──
const revoking = ref<{ agent: Agent; key: Key } | null>(null);
const revokeOpen = computed({ get: () => !!revoking.value, set: (v) => !v && (revoking.value = null) });
async function revoke() {
  const { key } = revoking.value!;
  await api(`/api/agents/tokens/${key.id}`, { method: "DELETE" });
  revoking.value = null;
  toast.success($t("settings.keys.isRevoked", { name: key.name }));
  await refresh();
}
/** Where it works. */
function reachOfKey(a: Agent, t: Key): string {
  if (t.reach === "owner") return $t("settings.keys.reach.owner", { name: a.owner?.name ?? "" });
  if (t.reach === "teams") return $t("settings.keys.reach.teams");
  const codes = a.engagements.filter((e) => t.engagementIds.includes(e.id)).map((e) => e.code);
  return codes.length ? $t("settings.keys.reach.some", { where: formatList(codes) }) : reachWithout(t.rights);
}
/** What about its owner is in the way. */
function problemOf(a: Agent, t: Key): string {
  if (!t.active) return "";
  if (t.reach === "owner" && !a.owner?.isActive) return $t("settings.agents.needsOwner");
  if (t.lostThemes) return $t("settings.agents.cantDesign");
  if (t.lostInventory) return $t("settings.agents.cantInventory");
  if (!t.rights.includes("engagements") || a.owner?.plans) return "";
  return a.owner ? $t("settings.agents.cantLead", { name: a.owner.name }) : $t("settings.agents.nobodyLeads");
}
</script>

<template>
  <AppPage :title="$t('settings.menu.agents')" :description="$t('settings.agents.about')">
    <template #actions>
      <Button v-if="can('findings.write')" variant="secondary" icon="key-round" @click="makingOwn = true">{{ $t("settings.keys.newKey") }}</Button>
      <Button variant="primary" icon="plus" @click="makeKey(null)">{{ $t("settings.keys.newAgent") }}</Button>
    </template>

    <dl class="mb-8 flex flex-wrap gap-x-10 gap-y-2 border-y border-line py-3 text-sm">
      <div v-for="a in ADDRESSES" :key="a.address" class="flex min-w-0 items-center gap-2">
        <dt class="shrink-0 text-muted">{{ a.label }}</dt>
        <dd class="flex min-w-0 items-center gap-1">
          <code class="min-w-0 truncate font-mono text-xs text-ink">{{ a.address }}</code>
          <Button size="xs" variant="ghost" square icon="copy" :aria-label="a.copy" @click="copyText(a.address, $t('settings.agents.addressCopied'))" />
        </dd>
      </div>
    </dl>

    <div class="mb-3 flex items-center gap-2">
      <h2 class="text-sm font-semibold text-ink">{{ $t("settings.agents.agents") }}</h2>
      <span class="text-xs tabular-nums text-muted">{{ rows.length }}</span>
      <Switch v-if="inactive" v-model="showInactive" :label="$t('settings.agents.showOff', { count: inactive })" class="ml-auto" />
    </div>

    <table v-if="rows.length" :aria-label="$t('settings.agents.agents')" class="sk-table sk-directory table-fixed">
      <thead>
        <tr>
          <th>{{ $t("settings.agents.agent") }}</th>
          <th class="hidden w-40 @[31rem]/page:table-cell">{{ $t("settings.keys.owner") }}</th>
          <th class="hidden w-28 text-right @[54rem]/page:table-cell">{{ $t("settings.keys.where") }}</th>
          <th class="hidden w-28 text-right @[66rem]/page:table-cell">{{ $t("settings.agents.findings") }}</th>
          <th class="w-28 text-right">{{ $t("settings.keys.title") }}</th>
          <th class="hidden w-28 text-right @[40rem]/page:table-cell">{{ $t("settings.agents.lastActive") }}</th>
          <th class="w-13 @[54rem]/page:w-36"><span class="sr-only">{{ $t("settings.keys.addKey") }}</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="a in rows" :key="a.id" data-href :class="!a.isActive && 'sk-past grayscale'" @click="selectedId = a.id">
          <td class="py-2">
            <div class="flex min-w-0 items-center gap-3">
              <PersonAvatar :person="{ name: a.name, kind: 'agent' }" :size="26" />
              <div class="min-w-0">
                <p class="flex flex-wrap items-center gap-1 font-medium text-ink [overflow-wrap:anywhere]">
                  <button type="button" class="text-left">{{ a.name }}</button>
                  <Badge v-if="!a.isActive" tone="muted">{{ $t("settings.agents.deactivated") }}</Badge>
                </p>
                <p class="line-clamp-2 text-xs text-muted [overflow-wrap:anywhere]" :title="a.description || undefined">{{ a.description || $t("settings.agents.noDescription") }}</p>
              </div>
            </div>
          </td>
          <td class="hidden @[31rem]/page:table-cell"><PersonCard v-if="a.owner" :person="a.owner" @click.stop /><span v-else class="text-xs text-faint">{{ $t("settings.agents.none") }}</span></td>
          <td class="hidden text-right @[54rem]/page:table-cell">
            <Tooltip v-if="a.engagements.length" :content="a.engagements.map((e) => e.code).join(', ')">
              <span class="tabular-nums text-ink-2">{{ a.engagements.length }}</span>
            </Tooltip>
            <span v-else class="text-xs text-faint">{{ $t("settings.agents.none") }}</span>
          </td>
          <td class="hidden text-right tabular-nums text-ink-2 @[66rem]/page:table-cell">{{ a.findingsSubmitted }}</td>
          <td class="text-right">
            <span v-if="a.connectedApp" class="text-xs text-muted">{{ $t("settings.agents.connectedApp") }}</span>
            <span v-else-if="activeKeys(a)" class="text-xs tabular-nums text-ink-2">{{ $t("settings.agents.active", { count: activeKeys(a) }) }}</span>
            <span v-else class="text-xs text-warning">{{ $t("settings.agents.noKey") }}</span>
          </td>
          <td class="hidden text-right text-xs tabular-nums text-muted @[40rem]/page:table-cell">{{ a.lastActiveAt ? timeAgo(a.lastActiveAt) : $t("settings.agents.never") }}</td>
          <td class="text-right">
            <Button v-if="a.isActive && !a.connectedApp" size="xs" variant="secondary" icon="key-round" :aria-label="$t('settings.keys.addFor', { agent: a.name })" class="max-w-full" @click.stop="makeKey(a)"><span class="hidden @[54rem]/page:inline">{{ $t("settings.keys.addKey") }}</span></Button>
          </td>
        </tr>
      </tbody>
    </table>
    <EmptyState v-else icon="bot" :title="$t('settings.agents.emptyTitle')" :description="$t('settings.agents.emptyAbout')" compact>
      <Button variant="primary" icon="plus" @click="makeKey(null)">{{ $t("settings.keys.newAgent") }}</Button>
    </EmptyState>

    <Switch v-if="connected" :model-value="connected.everybody" class="mt-10 rounded-xl border border-line px-4 py-3" :label="$t('settings.agents.everybody')" :help="$t('settings.agents.everybodyHelp')" @update:model-value="letEverybody" />

    <section class="mt-8 flex flex-col gap-3">
      <header>
        <h2 class="text-sm font-semibold text-ink">{{ $t("settings.agents.personal") }} <span class="ml-1 text-xs font-normal tabular-nums text-muted">{{ keys.length }}</span></h2>
        <p class="mt-0.5 text-sm text-ink-2">{{ $t("settings.agents.personalAbout") }}</p>
      </header>
      <OwnKeys :keys="keys" everybody @changed="refreshKeys()" />
    </section>

    <section v-if="connected" class="mt-8 flex flex-col gap-3">
      <header>
        <h2 class="text-sm font-semibold text-ink">{{ $t("account.apps.title") }} <span class="ml-1 text-xs font-normal tabular-nums text-muted">{{ connected.items.length }}</span></h2>
        <p class="mt-0.5 text-sm text-ink-2">{{ $t("settings.agents.appsAbout") }}</p>
      </header>
      <ConnectedApps :apps="connected.items" :address="connected.address" everybody @changed="refreshConnected()" />
    </section>

    <AgentKeyDialog v-model:open="making" :agent="makingFor" :options="options ?? null" :origin="origin" @made="madeOne" />
    <OwnKeyDialog v-model:open="makingOwn" :origin="origin" @made="refreshKeys()" />

    <!-- Detail -->
    <Sheet v-model:open="sheetOpen" :title="selected?.name" width-class="w-[min(94vw,560px)]">
      <div v-if="selected" class="flex flex-col gap-6 px-5 py-5">
        <form class="flex flex-col gap-4" @submit.prevent="saveEdit">
          <TextField v-model="edit.name" :label="$t('app.common.name')" />
          <TextArea v-model="edit.description" :label="$t('settings.agents.description')" :rows="2" />
          <Select v-model="edit.ownerId" :label="$t('settings.keys.owner')" :options="ownerOptions" />
          <div class="flex justify-end">
            <Button type="submit" variant="primary" size="sm" :disabled="!editDirty || !edit.name.trim()">{{ $t("app.common.save") }}</Button>
          </div>
        </form>

        <section v-if="selected.connectedApp">
          <h3 class="mb-2 text-sm font-semibold text-ink">{{ $t("settings.keys.title") }}</h3>
          <p class="text-sm text-muted">{{ selected.owner ? $t("settings.agents.ofApp", { name: selected.owner.name }) : $t("settings.agents.ofSomebodysApp") }}</p>
        </section>
        <section v-else>
          <div class="mb-2 flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-ink">{{ $t("settings.keys.title") }}</h3>
            <Button size="sm" variant="secondary" icon="key-round" :disabled="!selected.isActive" @click="makeKey(selected)">{{ $t("settings.keys.addKey") }}</Button>
          </div>
          <ul v-if="selected.tokens.length" class="divide-y divide-line border-y border-line">
            <li v-for="t in selected.tokens" :key="t.id" class="flex items-start gap-3 py-2.5">
              <div :class="['min-w-0 flex-1 [overflow-wrap:anywhere]', !t.active && 'sk-past']">
                <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
                  {{ t.name }} <span class="font-mono text-xs text-muted">{{ t.prefix }}…</span>
                  <Badge v-if="t.revokedAt" tone="muted">{{ $t("settings.keys.revoked") }}</Badge>
                  <Badge v-else-if="!t.active" tone="danger">{{ $t("settings.keys.expired") }}</Badge>
                </p>
                <p class="mt-0.5 text-sm text-ink-2">{{ $t("settings.keys.canDo", { what: rightsInWords(t.rights) }) }} {{ reachOfKey(selected, t) }}. <template v-if="t.inventories">{{ $t("settings.keys.reach.inventory", { whose: inventoriesInWords(t.inventories) }) }}</template></p>
                <p class="mt-0.5 text-xs text-muted">{{ keyFacts(t) }}</p>
                <p v-if="problemOf(selected, t)" class="mt-0.5 text-xs text-warning">{{ problemOf(selected, t) }}</p>
              </div>
              <Button v-if="t.active" size="xs" variant="ghost" :aria-label="$t('settings.keys.revokeThis', { name: t.name })" @click="revoking = { agent: selected, key: t }">{{ $t("settings.keys.revoke") }}</Button>
            </li>
          </ul>
          <p v-else class="text-sm text-muted">{{ $t("settings.agents.noKeys") }}</p>
        </section>

        <section>
          <h3 class="mb-2 text-sm font-semibold text-ink">{{ $t("settings.keys.where") }}</h3>
          <ul v-if="selected.engagements.length" class="divide-y divide-line border-y border-line">
            <li v-for="e in selected.engagements" :key="e.id">
              <NuxtLink :to="`/engagements/${e.id}`" class="flex items-center gap-3 py-2 text-sm hover:bg-hover">
                <RefTag :value="e.code" />
                <span class="min-w-0 flex-1 truncate text-ink">{{ e.title }}</span>
                <EngagementStatusBadge :status="e.status" />
              </NuxtLink>
            </li>
          </ul>
          <p v-if="selected.beyond" class="mt-2 text-sm text-muted">{{ $t("settings.agents.beyond", { count: selected.beyond }) }}</p>
          <p v-else-if="!selected.engagements.length" class="text-sm text-muted">{{ $t("settings.agents.noEngagements") }}</p>
          <p class="mt-2 text-xs text-muted">{{ $t("settings.agents.submitted", { count: selected.findingsSubmitted, date: fullDate(selected.createdAt) }) }}</p>
        </section>

        <section class="flex flex-col items-start gap-2 border-t border-line pt-5">
          <template v-if="selected.isActive">
            <Button variant="ghost" icon="power" class="text-danger" @click="setActive(selected, false)">{{ $t("settings.agents.deactivate") }}</Button>
            <p class="text-xs text-muted">{{ $t("settings.agents.deactivateHelp") }}</p>
          </template>
          <Button v-else variant="secondary" icon="power" @click="setActive(selected, true)">{{ $t("settings.agents.activate") }}</Button>
        </section>
      </div>
    </Sheet>

    <!-- Revoke -->
    <Dialog v-model:open="revokeOpen" :title="$t('settings.keys.revokeTitle')" size="sm">
      <p class="text-sm text-ink-2">{{ $t("settings.keys.revokeAgents", { key: revoking?.key.name, agent: revoking?.agent.name }) }}</p>
      <template #footer>
        <Button variant="ghost" @click="revoking = null">{{ $t("app.common.cancel") }}</Button>
        <Button variant="danger" @click="revoke">{{ $t("settings.keys.revoke") }}</Button>
      </template>
    </Dialog>
  </AppPage>
</template>
