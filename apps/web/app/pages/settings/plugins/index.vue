<script setup lang="ts">
import { MAX_PACKAGE_BYTES } from "@flawtrail/plugin-kit";
import { Button, Dialog, EmptyState, Icon, Notice, Segmented, Select, StatusMark, Switch, Tabs, TextField, toast } from "@flawtrail/ui";

// Plugins: what is installed, what can be, and the organisation's rules for
// which exact versions an administrator may install.

useHead({ title: "Plugins" });
const route = useRoute();
const { data, refresh } = mustLoad(await useFetch<PluginList>("/api/plugins"));
const { load: loadUi } = usePlugins();
const { refresh: refreshCount } = usePluginUpdates();
const reload = () => Promise.all([refresh(), refreshCount(), loadUi(true)]);

const tab = computed({ get: () => (route.query.tab === "browse" || route.query.tab === "sources" ? route.query.tab : "installed"), set: (v) => void navigateTo({ query: v === "installed" ? {} : { tab: v } }, { replace: true }) });
const installed = computed(() => data.value?.installed ?? []);
const policy = computed(() => data.value!.policy);
const updates = computed(() => installed.value.filter((p) => p.update).length);

async function setEnabled(p: InstalledPlugin, enabled: boolean) {
  await api(`/api/plugins/${p.id}`, { method: "PATCH", body: { enabled } }).then(() => toast.success(`${p.name} is ${enabled ? "on" : "off"}`)).catch(() => undefined);
  await reload();
}

// ── Browse ──
const search = ref("");
const category = ref("");
const categories = computed(() => [{ label: "All categories", value: "" }, ...[...new Set((data.value?.available ?? []).map((a) => a.category))].map((c) => ({ label: PLUGIN_CATEGORIES[c] ?? c, value: c }))]);
const offers = computed(() => {
  const q = search.value.trim().toLowerCase();
  return (data.value?.available ?? []).filter((a) => (!category.value || a.category === category.value) && (!q || [a.name, a.description, a.publisher, a.repository?.url ?? ""].some((t) => t.toLowerCase().includes(q))));
});
const checked = computed(() => offers.value.filter((a) => !a.repository));
const untrusted = computed(() => offers.value.filter((a) => a.repository));
/** Somewhere Flawtrail asks for new versions. What is in the folder is always current. */
const canRefresh = computed(() => data.value!.catalog.on || (policy.value.repositories && data.value!.repositories.length > 0));
const refreshing = ref(false);
async function lookAgain() {
  refreshing.value = true;
  try {
    await api("/api/plugins/refresh", { method: "POST" });
    await Promise.all([refresh(), refreshCount()]);
    const failed = [data.value!.catalog.error && "the signed list", ...(policy.value.repositories ? data.value!.repositories.filter((r) => r.error).map((r) => shortAddress(r.url)) : [])].filter(Boolean);
    if (failed.length) toast.error("Some sources couldn't be read", { description: `See Sources for ${failed.slice(0, 3).join(", ")}.` });
    else toast.success(updates.value ? `${plural(updates.value, "plugin")} ${updates.value === 1 ? "has" : "have"} a newer version` : "Everything is up to date");
  } finally {
    refreshing.value = false;
  }
}

// ── Install ──
const choice = shallowRef<PluginChoice | null>(null);
const notes = ref("");
function pick(id: string, v: AvailablePlugin["newest"], repository: AvailablePlugin["repository"] = null) {
  if (!v) return;
  notes.value = v.notes;
  const file = { id, sha256: v.sha256 };
  choice.value = v.source === "repository" ? { source: v.source, repository: repository!.id, ...file } : { source: v.source, ...file };
}
const update = (p: InstalledPlugin) => pick(p.id, p.update, data.value!.repositories.find((r) => r.url === p.repository));
/** A plugin's own page sends people here for its new version. */
onMounted(async () => {
  const asked = installed.value.find((p) => p.id === route.query.get);
  if (!asked) return;
  await navigateTo({ query: {} }, { replace: true });
  update(asked);
});
const fileInput = useTemplateRef<HTMLInputElement>("fileInput");
async function pickFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (file.size > MAX_PACKAGE_BYTES) return void toast.error("That file is too large for a plugin");
  notes.value = "";
  choice.value = { source: "file", file: await file.text() };
}
async function done(r: { id: string; missing: string[] }) {
  await reload();
  if (r.missing.length) await navigateTo(`/settings/plugins/${r.id}`);
  else tab.value = "installed";
}

// ── Rules ──
const rulesOpen = ref(false);
const rules = reactive({ trust: "reviewed" as PluginList["policy"]["trust"], files: false, repositories: false });
function openRules() {
  Object.assign(rules, { trust: policy.value.trust, files: policy.value.files, repositories: policy.value.repositories });
  rulesOpen.value = true;
}
const saving = ref(false);
async function saveRules() {
  saving.value = true;
  try {
    await api("/api/plugins/policy", { method: "PATCH", body: rules });
    rulesOpen.value = false;
    await refresh();
    toast.success("Rules saved");
  } finally {
    saving.value = false;
  }
}
const RULE = { official: "Only plugins made by the Flawtrail project.", reviewed: "Also plugins from others, when a Flawtrail maintainer has reviewed that exact version.", unreviewed: "Every plugin on the list, including versions that nobody has reviewed." } as const;
async function setAll(enabled: boolean) {
  await api("/api/plugins/policy", { method: "PATCH", body: { enabled } });
  await reload();
  toast.success(enabled ? "Plugins are on" : "All plugins are off", { description: enabled ? "Each plugin is on or off as before." : "Nothing runs until you turn them on again." });
}
</script>

<template>
  <AppPage v-if="data" title="Plugins" description="Connect ticket systems, chat, scanners and other tools. Plugins run in a sandbox and only get the permissions you allow.">
    <template #actions>
      <Button variant="secondary" icon="shield-check" @click="openRules">Rules</Button>
      <Button v-if="policy.files" variant="secondary" icon="file-up" @click="fileInput?.click()">Install from a file</Button>
      <input ref="fileInput" type="file" accept=".json,.flawtrail-plugin" class="sr-only" tabindex="-1" aria-label="Plugin file" @change="pickFile" />
    </template>

    <div v-if="!policy.enabled" class="mb-5 flex flex-wrap items-center gap-3 rounded-lg bg-warning-soft px-4 py-3 text-sm text-ink-2">
      <Icon name="power" :size="16" class="shrink-0 text-warning" /><span class="min-w-0 flex-1">All plugins are turned off. Nothing runs, and their content is hidden.</span>
      <Button size="sm" variant="primary" @click="setAll(true)">Turn on</Button>
    </div>
    <Notice v-else-if="installed.some((p) => p.enabled) && (!data.host.configured || data.host.problem)" tone="danger" icon="circle-alert" size="md" class="mb-5" role="alert">
      Plugins can't run: {{ data.host.configured ? data.host.problem : "no plugin host is set up (PLUGIN_HOST_URL)." }}
    </Notice>

    <Tabs v-model="tab" list-class="px-0!" aria-label="Plugins" :tabs="[{ label: 'Installed', value: 'installed', count: installed.length }, { label: 'Browse', value: 'browse' }, { label: 'Sources', value: 'sources' }]" />

    <section v-if="tab === 'installed'" class="pt-5" aria-label="Installed plugins">
      <p v-if="updates" class="mb-3 text-sm text-muted">{{ plural(updates, "plugin") }} {{ updates === 1 ? "has" : "have" }} a newer version. Nothing is updated until you allow it.</p>
      <table v-if="installed.length" aria-label="Installed plugins" class="sk-table sk-directory table-fixed">
        <thead>
          <tr>
            <th>Plugin</th>
            <th class="hidden w-32 @[40rem]/page:table-cell">Trust</th>
            <th class="hidden w-36 @[31rem]/page:table-cell">Status</th>
            <th class="hidden w-40 @[46rem]/page:table-cell"><span class="sr-only">Update</span></th>
            <th class="w-16 text-right">On</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in installed" :key="p.id" data-href @click="navigateTo(`/settings/plugins/${p.id}`)">
            <td class="py-2.5">
              <div class="flex items-center gap-3">
                <PluginIcon :plugin="p" :size="36" />
                <div class="min-w-0">
                  <p class="truncate font-medium text-ink"><NuxtLink :to="`/settings/plugins/${p.id}`" class="focus-visible:-outline-offset-2" @click.stop>{{ p.name }}</NuxtLink></p>
                  <p :class="['truncate text-xs', p.repository ? 'text-danger' : 'text-muted']">{{ [p.version, p.repository ? `untrusted, from ${shortAddress(p.repository)}` : p.publisher].filter(Boolean).join(", ") }}</p>
                  <p v-if="p.waiting" class="text-xs text-muted">{{ p.waiting.version }} needs Flawtrail {{ p.waiting.needs }}</p>
                  <div :class="['mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2', p.update ? '@[46rem]/page:hidden' : '@[31rem]/page:hidden']">
                    <StatusMark :tone="pluginState(p, !policy.enabled).tone" :label="pluginState(p, !policy.enabled).label" size="xs" class="@[31rem]/page:hidden" />
                    <Button v-if="p.update" size="sm" variant="secondary" @click.stop="update(p)">Update to {{ p.update.version }}</Button>
                  </div>
                </div>
              </div>
            </td>
            <td class="hidden @[40rem]/page:table-cell"><PluginTrust :trust="p.trust" /></td>
            <td class="hidden @[31rem]/page:table-cell"><StatusMark :tone="pluginState(p, !policy.enabled).tone" :label="pluginState(p, !policy.enabled).label" :title="p.stopped || undefined" /></td>
            <td class="hidden text-right @[46rem]/page:table-cell" @click.stop><Button v-if="p.update" size="sm" variant="secondary" @click="update(p)">Update to {{ p.update.version }}</Button></td>
            <td class="text-right" @click.stop><Switch :model-value="p.enabled" :disabled="!!p.missing.length" :aria-label="`${p.name} on`" class="justify-end" @update:model-value="(v: boolean) => setEnabled(p, v)" /></td>
          </tr>
        </tbody>
      </table>
      <EmptyState v-else icon="blocks" title="No plugins yet" description="Browse the plugins you can install. You decide what each one can read and which systems it can contact." compact>
        <Button variant="primary" @click="tab = 'browse'">Browse plugins</Button>
      </EmptyState>
      <div v-if="policy.enabled && installed.length" class="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p class="text-sm text-muted">If something is wrong and you don't know which plugin causes it, turn them all off.</p>
        <Button size="sm" variant="secondary" icon="power" @click="setAll(false)">Turn all off</Button>
      </div>
    </section>

    <section v-else-if="tab === 'browse'" class="pt-5" aria-label="Plugins to install">
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <TextField v-model="search" icon="search" type="search" placeholder="Search plugins" aria-label="Search plugins" class="w-full sm:w-72" />
        <Select v-model="category" :options="categories" aria-label="Category" class="w-40" />
        <span class="flex-1" />
        <Button v-if="canRefresh" size="sm" variant="ghost" icon="refresh-cw" :loading="refreshing" @click="lookAgain">Check for new versions</Button>
      </div>
      <ul v-if="checked.length" class="grid gap-3 @2xl/page:grid-cols-2 @6xl/page:grid-cols-3">
        <PluginCard v-for="a in checked" :key="a.id" :plugin="a" @look="pick(a.id, a.newest)" />
      </ul>
      <EmptyState v-else-if="!untrusted.length" icon="search" title="No plugins match" compact />
      <section v-if="untrusted.length" :class="checked.length ? 'mt-8' : ''" aria-labelledby="untrusted-heading">
        <h2 id="untrusted-heading" class="flex items-center gap-2 text-md font-semibold text-danger"><Icon name="shield-alert" :size="18" />Untrusted repositories</h2>
        <p class="mt-1 mb-3 max-w-2xl text-sm leading-relaxed text-ink-2">Nobody has reviewed these plugins. The descriptions are written by the authors and may not be true.</p>
        <ul class="grid gap-3 @2xl/page:grid-cols-2 @6xl/page:grid-cols-3">
          <PluginCard v-for="a in untrusted" :key="`${a.repository!.id} ${a.id}`" :plugin="a" @look="pick(a.id, a.newest, a.repository)" />
        </ul>
      </section>
      <p class="mt-5 text-xs text-muted">Looking for more? Add sources under <button type="button" class="font-medium sk-link" @click="tab = 'sources'">Sources</button>.</p>
    </section>

    <section v-else class="pt-5" aria-label="Plugin sources">
      <div v-if="canRefresh" class="mb-3 flex justify-end"><Button size="sm" variant="ghost" icon="refresh-cw" :loading="refreshing" @click="lookAgain">Check for new versions</Button></div>
      <PluginSources :data="data" @changed="reload" @rules="openRules" />
    </section>

    <PluginInstall v-model:choice="choice" :notes="notes" @installed="done" />

    <Dialog v-model:open="rulesOpen" title="Plugin rules" description="What administrators can install. Plugins that are already installed aren't affected." size="md">
      <div class="flex flex-col gap-5">
        <Field label="From the plugin list">
          <Segmented v-model="rules.trust" full :options="[{ label: 'Official', value: 'official' }, { label: 'Official and reviewed', value: 'reviewed' }, { label: 'All', value: 'unreviewed' }]" />
          <p class="mt-1.5 text-xs text-muted">{{ RULE[rules.trust] }}</p>
        </Field>
        <Switch v-model="rules.files" label="Allow your own plugins" help="From a file, or from the plugin folder on this server. Nobody else has reviewed them." />
        <div class="flex flex-col gap-3">
          <Switch v-model="rules.repositories" label="Allow untrusted git repositories" help="Administrators can add any public repository. Nobody reviews what is in it." />
          <PluginUntrusted v-if="rules.repositories" title="This allows plugins from people you may not know">
            <p>A plugin from a repository can leak everything an administrator lets it read. Leave this off unless you need it. For your own plugins, the plugin folder on this server is safer.</p>
          </PluginUntrusted>
        </div>
        <p class="text-xs leading-relaxed text-muted">Trust applies to one exact version. It doesn't give a plugin more access: official plugins run in the same sandbox as the others.</p>
      </div>
      <template #footer>
        <Button variant="ghost" @click="rulesOpen = false">Cancel</Button>
        <Button variant="primary" :loading="saving" @click="saveRules">Save rules</Button>
      </template>
    </Dialog>
  </AppPage>
</template>
