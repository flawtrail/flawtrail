<script setup lang="ts">
import { Button, Dialog, Icon, Notice, StatusMark, Switch, toast } from "@flawtrail/ui";

// One installed plugin: its settings, what it may do, what it did lately and
// its versions.

const route = useRoute();
const id = computed(() => String(route.params.id));
const { data, refresh } = mustLoad(await useFetch<PluginDetail>(() => `/api/plugins/${id.value}`));
const p = computed(() => data.value!);
useHead(() => ({ title: `${p.value.name} · Plugins` }));
const { load: loadUi } = usePlugins();
const { can } = useMe();
const { refresh: refreshCount } = usePluginUpdates();
const reload = () => Promise.all([refresh(), refreshCount(), loadUi(true)]);
const state = computed(() => pluginState(p.value));
/** Of an earlier version, or of one whose file can't be read any more. */
const unusedKeys = computed(() => Object.keys(p.value.keys).filter((key) => !p.value.fields.some((f) => f.key === key && f.type === "keys")));
const { version: flawtrail } = useRuntimeConfig().public;

async function setEnabled(enabled: boolean) {
  await api(`/api/plugins/${p.value.id}`, { method: "PATCH", body: { enabled } }).then(() => toast.success(`${p.value.name} is ${enabled ? "on" : "off"}`)).catch(() => undefined);
  await reload();
}
async function setAgentTools(agentTools: boolean) {
  await api(`/api/plugins/${p.value.id}`, { method: "PATCH", body: { agentTools } }).then(() => toast.success(agentTools ? "AI agents can use it" : "AI agents can no longer use it")).catch(() => undefined);
  await reload();
}
const copyAddress = (address: string) => copyText(address, "URL copied");

const busy = ref(false);
const renewing = ref(false);
async function renewAddress() {
  busy.value = true;
  try {
    await api(`/api/plugins/${p.value.id}/address`, { method: "POST" });
    await refresh();
    renewing.value = false;
    toast.success("New URLs generated");
  } finally {
    busy.value = false;
  }
}

// ── Versions ──
const goingBack = ref<PluginDetail["versions"][number] | null>(null);
const backAbout = ref<PluginAbout | null>(null);
async function look(v: PluginDetail["versions"][number]) {
  backAbout.value = await api(`/api/plugins/${p.value.id}/versions/${v.id}`);
  goingBack.value = v;
}
async function goBack() {
  busy.value = true;
  try {
    const a = backAbout.value!;
    await api(`/api/plugins/${p.value.id}/version`, { method: "POST", body: { versionId: goingBack.value!.id, approved: { permissions: a.permissions.map((x) => x.key), hosts: a.hosts, tools: a.tools.map((t) => t.key) } } });
    toast.success(`${p.value.name} is now version ${goingBack.value!.version}`);
    goingBack.value = null;
    await reload();
  } finally {
    busy.value = false;
  }
}

// ── Remove ──
const removing = ref(false);
async function remove() {
  busy.value = true;
  try {
    await api(`/api/plugins/${p.value.id}`, { method: "DELETE" });
    toast.success(`Removed ${p.value.name}`);
    await loadUi(true);
    await navigateTo("/settings/plugins");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AppPage v-if="data" :back="{ to: '/settings/plugins', label: 'Plugins' }">
    <template #header>
      <header class="mb-6 flex flex-wrap items-start gap-4">
        <PluginIcon :plugin="p" :size="48" />
        <div class="min-w-0 flex-1">
          <h1 class="font-display text-[1.625rem] font-extrabold leading-tight tracking-[-0.04em] text-ink">{{ p.name }}</h1>
          <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">Version {{ p.version }}<template v-if="p.publisher">, {{ p.repository ? "says it's by" : "by" }} {{ p.publisher }}</template> <PluginTrust :trust="p.trust" /></p>
          <p class="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">{{ p.description }}</p>
        </div>
        <div class="flex items-center gap-3 pt-1">
          <StatusMark :tone="state.tone" :label="state.label" />
          <Switch :model-value="p.enabled" :disabled="!!p.missing.length" size="md" :aria-label="`${p.name} on`" @update:model-value="setEnabled" />
        </div>
      </header>
    </template>

    <Notice v-if="p.stopped || p.missing.length" :tone="p.stopped ? 'danger' : 'warning'" icon="circle-alert" size="md" class="mb-5" role="status">
      {{ p.stopped || `Fill in ${p.missing.join(", ")} to turn it on.` }}
      <template v-if="p.stopped && p.update">
        <!-- Without the old file nobody can tell where its secrets were meant to go, so those aren't kept. -->
        <NuxtLink :to="`/settings/plugins?get=${p.id}`" class="font-medium sk-link">Install version {{ p.update.version }}</NuxtLink>{{ p.about ? "." : ". Its settings stay, but its tokens and other secrets have to be filled in again." }}
      </template>
    </Notice>

    <section v-if="(p.update && !p.stopped) || p.waiting" class="sk-card mb-5 divide-y divide-line px-5" aria-label="Newer versions">
      <div v-if="p.update && !p.stopped" class="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
        <div class="flex min-w-0 flex-1 basis-64 gap-3">
          <Icon name="circle-arrow-up" :size="18" class="mt-px shrink-0 text-accent" />
          <div class="min-w-0">
            <h2 class="text-sm font-semibold text-ink">Version {{ p.update.version }} is out</h2>
            <PluginNews :notes="p.update.notes || 'The publisher added no release notes.'" class="mt-1 max-w-3xl" />
          </div>
        </div>
        <LinkButton :to="`/settings/plugins?get=${p.id}`" variant="primary" size="sm">Update to {{ p.update.version }}</LinkButton>
      </div>
      <div v-if="p.waiting" class="flex gap-3 py-4">
        <Icon name="hourglass" :size="18" class="mt-px shrink-0 text-muted" />
        <div class="min-w-0">
          <h2 class="text-sm font-semibold text-ink">Version {{ p.waiting.version }} needs Flawtrail {{ p.waiting.needs }}</h2>
          <p class="mt-0.5 text-sm text-ink-2">You run {{ flawtrail }}. The installed version keeps working until you update Flawtrail.</p>
        </div>
      </div>
    </section>

    <PluginUntrusted v-if="p.repository" title="Untrusted: nobody has reviewed this plugin" class="mb-5">
      <p>It comes from <strong class="font-semibold text-ink">{{ shortAddress(p.repository) }}</strong>. Whoever controls that repository decides what each new version does. New versions are only installed when you allow them. Turn the plugin off if you no longer trust the owner.</p>
    </PluginUntrusted>

    <div class="grid items-start gap-x-5 @4xl/page:grid-cols-[minmax(0,1fr)_21rem]">
      <div class="min-w-0">
        <SettingsSection v-if="p.fields.some((f) => f.type !== 'keys')" title="Settings" description="These apply to everyone in your organisation.">
          <PluginFields :plugin="p" @saved="reload" />
        </SettingsSection>

        <SettingsSection v-for="f in p.fields.filter((x) => x.type === 'keys')" :id="f.key" :key="f.key" :title="f.label" :description="f.help">
          <PluginKeys :plugin="p" :field="f" @changed="reload" />
        </SettingsSection>
        <SettingsSection v-for="key in unusedKeys" :key="key" :title="$t('plugins.keys.unused')" :description="$t('plugins.keys.unusedHelp', { name: p.name })">
          <PluginKeys :plugin="p" :field="{ key, label: $t('plugins.keys.unused') }" unused @changed="reload" />
        </SettingsSection>

        <PluginAccess v-if="p.enabled && can('inventory.manage') && p.about?.permissions.some((x) => x.key.endsWith(':inventory'))" :plugin="p" />

        <section v-for="s in p.screens" :key="s.id" class="sk-card mb-5 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 p-5 sm:p-6">
          <div class="min-w-0 max-w-2xl">
            <h2 class="sk-card-title">{{ s.title }}</h2>
            <p v-if="s.about" class="mt-1 text-xs leading-relaxed text-muted">{{ s.about }}</p>
          </div>
          <LinkButton v-if="p.enabled" :to="`/settings/plugins/${p.id}/${s.id}`" variant="secondary">Open</LinkButton>
          <p v-else class="text-sm text-muted">Turn the plugin on to open this.</p>
        </section>

        <SettingsSection v-if="p.hooks.length" title="Incoming webhooks" description="URLs that other systems can call. Anyone who has a URL can use it, so treat it as a secret.">
          <div v-for="h in p.hooks" :key="h.id">
            <p class="text-sm font-medium text-ink">{{ h.label }}</p>
            <p v-if="h.help" class="text-xs text-muted">{{ h.help }}</p>
            <div class="mt-1.5 flex items-center gap-1">
              <code class="sk-input flex min-w-0 flex-1 items-center truncate font-mono text-xs select-all">{{ h.address }}</code>
              <Button variant="secondary" size="sm" icon="copy" @click="copyAddress(h.address)">Copy</Button>
            </div>
          </div>
          <Button variant="secondary" size="sm" icon="refresh-cw" class="w-fit" @click="renewing = true">Generate new URLs</Button>
        </SettingsSection>

        <SettingsSection v-if="p.about?.readme.trim()" title="From the publisher" stacked>
          <PluginReadme :readme="p.about.readme" :images="p.about.images" />
        </SettingsSection>

        <SettingsSection title="Recent runs" description="Use these to troubleshoot the plugin. Panels and checks are only logged when they fail or write to the log." stacked>
          <PluginRuns :plugin-id="p.id" />
        </SettingsSection>
      </div>

      <div class="min-w-0">
        <SettingsSection v-if="p.about" title="Permissions" description="Approved when this version was installed." stacked>
          <PluginAbout :about="p.about" />
        </SettingsSection>

        <SettingsSection v-if="p.about?.tools.length" title="AI agents" description="Agents can only use the plugin on engagements they are on." stacked>
          <Switch :model-value="p.agentTools" label="Let agents use this plugin" @update:model-value="setAgentTools" />
        </SettingsSection>

        <SettingsSection v-if="p.about" title="Details" stacked>
          <PluginFacts :about="p.about" :repository="p.repository" />
        </SettingsSection>

        <SettingsSection title="Versions" stacked description="Plugins are never updated automatically. The last ten versions you used are kept.">
          <ul class="divide-y divide-line border-y border-line">
            <li v-for="v in p.versions" :key="v.id" class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
              <span class="font-medium text-ink">{{ v.version }}</span>
              <PluginTrust :trust="v.trust" />
              <span class="min-w-0 flex-1 text-xs text-muted">Installed {{ formatDate(v.createdAt, { day: "numeric", month: "short", year: "numeric" }) }}</span>
              <span v-if="v.current" class="text-xs font-medium text-success">In use</span>
              <Button v-else size="sm" variant="ghost" @click="look(v)">Switch to this version</Button>
            </li>
          </ul>
        </SettingsSection>

        <SettingsSection title="Remove" description="Deletes the plugin's settings, secrets and stored data. What it wrote in findings, comments, notes and delivered reports is kept." stacked>
          <div><Button variant="secondary" icon="trash-2" class="text-danger" @click="removing = true">Remove {{ p.name }}</Button></div>
        </SettingsSection>
      </div>
    </div>

    <Dialog :open="!!goingBack" :title="`Use version ${goingBack?.version}`" size="lg" @update:open="(v) => !v && (goingBack = null)">
      <div v-if="backAbout" class="flex flex-col gap-5">
        <PluginUntrusted v-if="backAbout.trust === 'untrusted'" title="Untrusted: nobody has reviewed this version" />
        <PluginAbout :about="backAbout" :fresh="backAbout.fresh" />
      </div>
      <template #footer>
        <Button variant="ghost" @click="goingBack = null">Cancel</Button>
        <Button variant="primary" :loading="busy" @click="goBack">Allow and change version</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="renewing" title="Generate new URLs?" size="sm">
      <p class="text-sm text-ink-2">The current URLs stop working at once. Give the new ones to every system that calls {{ p.name }}.</p>
      <template #footer>
        <Button variant="ghost" @click="renewing = false">Cancel</Button>
        <Button variant="primary" :loading="busy" @click="renewAddress">Generate new URLs</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="removing" :title="`Remove ${p.name}?`" size="sm">
      <p class="text-sm text-ink-2">The plugin's settings, secrets and stored data are deleted. This can't be undone.</p>
      <p v-if="Object.keys(p.keys).length" class="mt-2 text-sm text-ink-2">So are its private keys. Without a saved copy, nobody can read what is encrypted for them.</p>
      <template #footer>
        <Button variant="ghost" @click="removing = false">Keep it</Button>
        <Button variant="danger" :loading="busy" @click="remove">Remove plugin</Button>
      </template>
    </Dialog>
  </AppPage>
</template>
