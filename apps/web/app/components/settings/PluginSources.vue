<script setup lang="ts">
import { Button, Checkbox, Dialog, ErrorText, Icon, Switch, TextField, toast } from "@flawtrail/ui";

// Where this organisation gets its plugins: with Flawtrail, from the signed list,
// from the server's folder and from git repositories nobody checked.
const props = defineProps<{ data: PluginList }>();
const emit = defineEmits<{ changed: []; rules: [] }>();
type Repository = PluginList["repositories"][number];

const shipped = computed(() => props.data.available.filter((a) => a.versions.some((v) => v.source === "bundled")).length);

// ── The list ──
const readList = computed({ get: () => props.data.policy.catalog, set: (on) => void setList(on) });
async function setList(catalog: boolean) {
  await api("/api/plugins/policy", { method: "PATCH", body: { catalog } }).then(() => toast.success(catalog ? "The list is on" : "The list is off", { description: catalog ? undefined : "You keep what you have, and hear of no new versions." })).catch(() => undefined);
  emit("changed");
}

// ── Add a repository ──
const adding = ref(false);
const url = ref("");
const sure = ref(false);
const error = ref("");
const busy = ref(false);
function openAdd() {
  url.value = "";
  sure.value = false;
  error.value = "";
  adding.value = true;
}
async function add() {
  busy.value = true;
  error.value = "";
  try {
    const r = await api<{ url: string; plugins: number }>("/api/plugins/repositories", { method: "POST", body: { url: url.value, untrusted: sure.value }, quiet: true });
    adding.value = false;
    toast.success(`Added ${shortAddress(r.url)}`, { description: `${plural(r.plugins, "plugin")} in it. Nothing is installed yet.` });
    emit("changed");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

// ── Remove one ──
const removing = ref<Repository | null>(null);
async function remove() {
  busy.value = true;
  try {
    await api(`/api/plugins/repositories/${removing.value!.id}`, { method: "DELETE" });
    toast.success(`Removed ${shortAddress(removing.value!.url)}`);
    removing.value = null;
    emit("changed");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <ul class="sk-card divide-y divide-line px-5">
      <li class="flex gap-3 py-4">
        <Icon name="blocks" :size="18" class="mt-0.5 shrink-0 text-muted" />
        <div class="min-w-0 flex-1">
          <h2 class="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">With Flawtrail <PluginTrust trust="official" /></h2>
          <p class="mt-0.5 text-sm text-ink-2">{{ plural(shipped, "plugin") }} made by the Flawtrail project, in every installation.</p>
        </div>
      </li>
      <li class="flex gap-3 py-4">
        <Icon name="shield-check" :size="18" class="mt-0.5 shrink-0 text-muted" />
        <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <h2 class="text-sm font-semibold text-ink">The signed list</h2>
          <p class="mt-0.5 text-sm text-ink-2">
            <template v-if="data.catalog.missing">{{ data.catalog.missing }}</template>
            <template v-else-if="data.catalog.home">New versions of the plugins above, and what other people share. Everybody can <PluginLink :href="data.catalog.home">read it on GitHub</PluginLink>.</template>
            <template v-else>{{ data.catalog.name || "A list" }} from {{ data.catalog.host }}, which whoever runs this server chose.</template>
          </p>
          <p v-if="data.catalog.on && data.catalog.fetchedAt" class="mt-0.5 text-xs text-muted">Read {{ timeAgo(data.catalog.fetchedAt) }}. Its signature is checked every time.</p>
          <p v-if="data.catalog.on && data.catalog.error" class="mt-1 text-sm text-danger">{{ data.catalog.error }}</p>
          <Switch v-if="!data.catalog.missing" v-model="readList" label="Look for new versions" :help="`Asks ${data.catalog.home ? 'GitHub' : data.catalog.host} every six hours, and stops a plugin that was withdrawn. Nothing about this installation is sent.`" class="mt-3 max-w-xl" />
        </div>
      </li>
      <li class="flex gap-3 py-4">
        <Icon name="folder-open" :size="18" class="mt-0.5 shrink-0 text-muted" />
        <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <h2 class="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">Your own folder <PluginTrust v-if="data.folder" trust="private" /></h2>
          <template v-if="data.folder">
            <p class="mt-0.5 text-sm text-ink-2">{{ plural(data.folder.plugins, "plugin") }} in <code class="rounded-xs bg-sunken px-1 py-px font-mono text-xs">{{ data.folder.path }}</code> on this server. New files show up automatically.</p>
            <p v-if="!data.policy.files" class="mt-1 text-sm text-warning">They can't be installed until you <button type="button" class="font-medium underline underline-offset-2" @click="emit('rules')">allow your own plugins</button>.</p>
            <ul v-if="data.folder.problems.length" class="mt-1 flex flex-col gap-0.5 text-sm text-danger"><li v-for="x in data.folder.problems" :key="x">{{ x }}</li></ul>
          </template>
          <p v-else class="mt-0.5 text-sm text-muted">Not set up. Whoever runs this server can point PLUGIN_FOLDER at a folder with plugin files.</p>
        </div>
      </li>
    </ul>

    <section class="overflow-hidden rounded-2xl border border-danger bg-panel" aria-labelledby="untrusted-repositories">
      <header class="flex flex-wrap items-start gap-3 bg-danger-soft px-5 py-4">
        <Icon name="shield-alert" :size="18" class="mt-0.5 shrink-0 text-danger" />
        <div class="min-w-0 flex-1 basis-64">
          <h2 id="untrusted-repositories" class="text-sm font-semibold text-danger">Untrusted git repositories</h2>
          <p class="mt-0.5 max-w-2xl text-sm leading-relaxed text-ink-2">Nobody checks what is in them: not Flawtrail, not a maintainer. Whoever controls a repository decides what its plugins do.</p>
        </div>
        <Button v-if="data.policy.repositories" variant="secondary" icon="plus" @click="openAdd">Add repository</Button>
      </header>
      <p v-if="!data.policy.repositories" class="border-t border-danger px-5 py-4 text-sm text-ink-2">
        Turned off for this organisation. <button type="button" class="font-medium text-accent underline underline-offset-2" @click="emit('rules')">Change the rules</button> to use them.
        <template v-if="data.repositories.length">Flawtrail doesn't look at the ones below any more, and nothing new can be installed from them.</template>
      </p>
      <p v-else-if="!data.repositories.length" class="border-t border-danger px-5 py-4 text-sm text-muted">None added.</p>
      <ul v-if="data.repositories.length" class="divide-y divide-line border-t border-danger px-5">
        <li v-for="r in data.repositories" :key="r.id" class="flex flex-wrap items-start gap-3 py-4">
          <Icon name="git-branch" :size="18" class="mt-0.5 shrink-0 text-muted" />
          <div class="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]">
            <h3 class="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink"><PluginLink :href="r.url"><TechText :text="shortAddress(r.url)" /></PluginLink> <PluginTrust trust="untrusted" /></h3>
            <p class="mt-0.5 text-sm text-ink-2">{{ plural(r.plugins, "plugin") }}, {{ r.installed ? `${r.installed} installed` : "none installed" }}</p>
            <p class="mt-0.5 text-xs text-muted">At commit <code class="font-mono">{{ r.commit.slice(0, 10) }}</code><template v-if="r.fetchedAt">, read {{ timeAgo(r.fetchedAt) }}</template></p>
            <p v-if="r.error" class="mt-1 text-sm text-danger">The last try didn't work: {{ r.error }}</p>
            <ul v-if="r.problems.length" class="mt-1 flex flex-col gap-0.5 text-sm text-danger"><li v-for="x in r.problems" :key="x">{{ x }}</li></ul>
          </div>
          <Button size="sm" variant="ghost" icon="trash-2" :aria-label="`Remove ${shortAddress(r.url)}`" @click="removing = r">Remove</Button>
        </li>
      </ul>
    </section>

    <Dialog v-model:open="adding" title="Add an untrusted repository" size="md">
      <form id="add-repository" class="flex flex-col gap-4" @submit.prevent="add">
        <PluginUntrusted title="Nobody will check these plugins for you">
          <ul class="flex list-disc flex-col gap-1 pl-5">
            <li>Whoever controls the repository, or breaks into it, decides what its plugins do.</li>
            <li>A plugin can send away everything you let it read, such as findings that aren't fixed yet.</li>
            <li>Names, publishers and pictures are only what the author wrote.</li>
          </ul>
        </PluginUntrusted>
        <Field label="Address of the repository" help="A public repository, over https. Flawtrail only reads the plugin files in it and never runs its scripts.">
          <TextField v-model="url" type="url" placeholder="https://github.com/team/plugin" aria-label="Address of the repository" autocomplete="off" />
        </Field>
        <Checkbox v-model="sure" label="I understand that this repository is untrusted" />
        <ErrorText v-if="error">{{ error }}</ErrorText>
      </form>
      <template #footer>
        <Button variant="ghost" @click="adding = false">Cancel</Button>
        <Button type="submit" form="add-repository" variant="danger" :loading="busy" :disabled="!sure || !url.trim()">Add untrusted repository</Button>
      </template>
    </Dialog>

    <Dialog :open="!!removing" :title="`Remove ${shortAddress(removing?.url ?? '')}?`" size="sm" @update:open="(v) => !v && (removing = null)">
      <p class="text-sm text-ink-2">Flawtrail stops looking there. {{ removing?.installed ? "The plugins you installed from it stay, but get no new versions. Remove those under Installed." : "Nothing is installed from it." }}</p>
      <template #footer>
        <Button variant="ghost" @click="removing = null">Keep it</Button>
        <Button variant="danger" :loading="busy" @click="remove">Remove repository</Button>
      </template>
    </Dialog>
  </div>
</template>
