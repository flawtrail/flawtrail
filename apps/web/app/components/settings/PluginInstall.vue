<script setup lang="ts">
import { Button, Checkbox, Dialog, ErrorText, LoadingText, Notice, toast } from "@flawtrail/ui";

// Before a plugin or a new version of one is put in use: everything it asks
// for, and a yes to exactly that. The server refuses when the file asks for
// anything else than what was shown here.
const choice = defineModel<PluginChoice | null>("choice", { default: null });
const props = defineProps<{ notes?: string }>();
const emit = defineEmits<{ installed: [r: { id: string; enabled: boolean; missing: string[] }] }>();

const about = ref<PluginAbout | null>(null);
const error = ref("");
const busy = ref(false);
const open = computed({ get: () => !!choice.value, set: (v) => !v && (choice.value = null) });

/** The tick for a plugin from an untrusted repository. Asked again for every version. */
const sure = ref(false);

async function look() {
  sure.value = false;
  about.value = null;
  error.value = "";
  const c = choice.value;
  if (!c) return;
  try {
    const r = await api<PluginAbout>("/api/plugins/inspect", { method: "POST", body: { choice: c }, quiet: true });
    if (choice.value === c) about.value = r;
  } catch (e) {
    error.value = errorMessage(e);
  }
}
watch(choice, look);

const update = computed(() => !!about.value?.replaces);
const asksMore = computed(() => update.value && !!(about.value!.fresh.permissions.length || about.value!.fresh.hosts.length || about.value!.fresh.tools.length));
const untrusted = computed(() => about.value?.trust === "untrusted");
/** The worst it could do, from what it asks for. */
const risk = computed(() => {
  const a = about.value!;
  const reads = a.permissions.filter((p) => !p.key.startsWith("write:")).length;
  const writes = a.permissions.some((p) => p.key.startsWith("write:"));
  const hosts = a.hosts.map((h) => hostWords(h, a.settings)).join(", ");
  if (reads && hosts) return `It can read what is listed below, for every engagement that allows plugins, and send it to ${hosts}.`;
  if (reads && a.screens) return "It can read what is listed below, for every engagement that allows plugins. It lists no systems it connects to, but it has its own page, and a malicious plugin could use that to send data out.";
  if (reads) return "It can read what is listed below, for every engagement that allows plugins, and decides how that is shown to people.";
  if (writes) return "It can change what is listed below.";
  return hosts ? `It can't read anything in Flawtrail, but it contacts ${hosts}.` : "It has no access to your data, but what it shows can still be wrong or misleading.";
});
const title = computed(() => (!about.value ? "Plugin" : update.value ? `Change ${about.value.name} to ${about.value.version}` : `Install ${about.value.name}`));

async function install() {
  const a = about.value!;
  busy.value = true;
  error.value = "";
  try {
    const r = await api<{ id: string; enabled: boolean; missing: string[] }>("/api/plugins", { method: "POST", body: { choice: choice.value, approved: { permissions: a.permissions.map((p) => p.key), hosts: a.hosts, tools: a.tools.map((t) => t.key) }, untrusted: sure.value }, quiet: true });
    choice.value = null;
    toast.success(update.value ? `${a.name} is now version ${a.version}` : `${a.name} is installed`, { description: r.missing.length ? `Fill in ${r.missing.join(", ")} to turn it on.` : undefined });
    emit("installed", r);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="title" :size="about?.readme.trim() ? '2xl' : 'lg'">
    <LoadingText v-if="!about && !error" class="py-6">Reading the plugin…</LoadingText>
    <div v-if="about" class="flex flex-col gap-5">
      <div class="flex items-start gap-3">
        <PluginIcon :plugin="about" />
        <div class="min-w-0">
          <p class="text-sm text-ink">{{ about.description }}</p>
          <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">Version {{ about.version }}, {{ untrusted ? "says it's by" : "by" }} {{ about.publisher }} <PluginTrust :trust="about.trust" /></p>
        </div>
      </div>
      <PluginUntrusted v-if="untrusted" title="Untrusted: nobody has reviewed this plugin">
        <p>It comes from <strong class="font-semibold text-ink">{{ shortAddress(about.repository) }}</strong>. Whoever controls that repository decides what it does. The name, publisher and description are written by them and aren't verified. {{ risk }}</p>
        <p>Flawtrail limits the plugin to the permissions below, but can't tell whether it is malicious.</p>
        <Checkbox v-model="sure" label="I know who runs this repository, and I trust them with this data" class="pt-1" />
      </PluginUntrusted>
      <Notice v-else-if="about.trust === 'private'">This comes from {{ about.source === "folder" ? "the folder on this server" : "a file" }}, so nobody has reviewed it. Install it only if you know who made it.</Notice>
      <Notice v-else-if="about.trust === 'unreviewed'">Nobody has reviewed this version. It has only passed the automatic checks.</Notice>
      <Notice v-if="asksMore" icon="shield-alert">This version asks for more permissions than version {{ about.replaces }}. New ones are marked below.</Notice>
      <p v-else-if="update" class="text-sm text-muted">You have version {{ about.replaces }}. This one asks for no new permissions.</p>
      <section v-if="update && props.notes" class="rounded-md bg-sunken px-4 py-3" aria-labelledby="plugin-news">
        <h3 id="plugin-news" class="mb-1 text-sm font-semibold text-ink">What is new</h3>
        <PluginNews :notes="props.notes" />
      </section>
      <div :class="['grid gap-6', about.readme.trim() && 'lg:grid-cols-[minmax(0,1fr)_20rem]']">
        <div class="flex min-w-0 flex-col gap-5 lg:order-last">
          <PluginAbout :about="about" :fresh="update ? about.fresh : null" />
          <PluginFacts :about="about" :repository="about.repository" class="border-t border-line pt-4" />
        </div>
        <section v-if="about.readme.trim()" class="min-w-0 max-lg:border-t max-lg:border-line max-lg:pt-5" aria-label="From the publisher"><PluginReadme :readme="about.readme" :images="about.images" /></section>
      </div>
    </div>
    <ErrorText v-if="error" class="mt-3">{{ error }}</ErrorText>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="error && !busy" variant="secondary" @click="look">Reload</Button>
      <Button v-if="about" :variant="untrusted ? 'danger' : 'primary'" :loading="busy" :disabled="untrusted && !sure" @click="install">{{ update ? "Allow and change version" : untrusted ? "Install untrusted plugin" : about.permissions.length || about.hosts.length || about.tools.length ? "Allow and install" : "Install" }}</Button>
    </template>
  </Dialog>
</template>
