<script setup lang="ts">
import { toast } from "@flawtrail/ui";
import { COVER_LAYOUT_META, type CoverLayout } from "@flawtrail/core";

useHead({ title: "Report themes" });

interface ThemeRow {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  archived: boolean;
  updatedAt: string;
  version: { number: number; date: string } | null;
  unpublished: boolean;
  engagements: number;
  primary: string;
  coverLayout: CoverLayout;
  usesCode: boolean;
  origin: { name: string; publisher: string; version: string } | null;
  update: { version: string } | null;
  withdrawn: string;
}

const route = useRoute();
const tab = computed({ get: () => (route.query.tab === "browse" ? "browse" : "yours"), set: (v) => void navigateTo({ query: v === "yours" ? {} : { tab: v } }, { replace: true }) });

const view = ref<"active" | "archived">("active");
const showArchived = computed(() => view.value === "archived");
const { data: themes, error, refresh, pending } = canFail(await useFetch<ThemeRow[]>("/api/themes", { query: computed(() => ({ archived: showArchived.value ? "1" : undefined })), default: () => [] }));

// A new theme starts from one that comes with the app, as it is now.
const { data: market, refresh: refreshMarket } = await useFetch<ThemeMarket>("/api/themes/market");
const starts = computed(() => (market.value?.themes ?? []).filter((t) => t.builtIn && !t.refused));
// Every list of themes elsewhere in the app has to follow what is done here.
const { load } = useWorkspace();
const again = () => Promise.all([refresh(), refreshMarket(), load(true)]);

// An update of the app brings new themes along, but adds none.
const appName = useRuntimeConfig().public.appName;
const waiting = computed(() => starts.value.filter((t) => !t.installed.length && !t.archived.length));
const addingAll = ref(false);
async function addAll() {
  addingAll.value = true;
  const names: string[] = [];
  try {
    for (const t of waiting.value) names.push((await addTheme(t, { tell: false })).name);
    toast.success(`Added ${listed(names)}`, { description: "Your organisation's name is in them." });
  } catch (e) {
    toast.error("Not every theme could be added", { description: errorMessage(e) });
  } finally {
    await again();
    addingAll.value = false;
  }
}
const creating = ref(false);
function startFrom(preset: string) {
  form.preset = preset;
  creating.value = true;
}
const form = reactive({ name: "", preset: starts.value[0]?.id ?? "", description: "" });
async function create() {
  if (!form.name.trim()) return;
  const t = await api<ThemeRow>("/api/themes", { method: "POST", body: { ...form } });
  void load(true);
  creating.value = false;
  toast.success("Theme created");
  await navigateTo(`/settings/themes/${t.id}`);
}

async function duplicate(t: ThemeRow) {
  const copy = await api<ThemeRow>(`/api/themes/${t.id}/duplicate`, { method: "POST" });
  toast.success(`Created ${copy.name}`);
  await again();
}
async function makeDefault(t: ThemeRow) {
  await api(`/api/themes/${t.id}/default`, { method: "POST" });
  toast.success(`${t.name} is now the default theme`);
  await again();
}
async function setArchived(t: ThemeRow, archived: boolean) {
  await api(`/api/themes/${t.id}/archive`, { method: "POST", body: { archived } });
  toast.success(archived ? `Archived ${t.name}` : `Restored ${t.name}`);
  await again();
}
function exportTheme(t: ThemeRow) {
  window.location.href = `/api/themes/${t.id}/export`;
}

const sharing = ref<{ id: string; name: string } | null>(null);
const updating = ref<ThemeRow | null>(null);
const updatable = computed(() => (showArchived.value ? [] : themes.value.filter((t) => t.update)));
const updatingAll = ref(false);
const updateOpen = computed({ get: () => !!updating.value, set: (v) => !v && (updating.value = null) });

const fileInput = ref<HTMLInputElement>();
async function importTheme(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = "";
  if (!file) return;
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    toast.error("That file isn't a theme export.");
    return;
  }
  const t = await api<ThemeRow>("/api/themes/import", { method: "POST", body: json as Record<string, unknown> });
  if (t.version) toast.success(`Imported ${t.name}`);
  else toast.warning(`Imported ${t.name} as a draft`, { description: "The code has errors. Open the theme to fix them, then publish." });
  await again();
}

function menu(t: ThemeRow) {
  return [
    { label: "Open designer", icon: "palette", onSelect: () => navigateTo(`/settings/themes/${t.id}`) },
    { label: "Duplicate", icon: "copy", onSelect: () => duplicate(t) },
    { label: "Export file", icon: "download", onSelect: () => exportTheme(t) },
    ...(t.archived ? [] : [{ label: "Share this theme", icon: "share-2", onSelect: () => (sharing.value = { id: t.id, name: t.name }) }]),
    ...(t.archived
      ? [{ label: "Restore", icon: "archive-restore", onSelect: () => setArchived(t, false) }]
      : [
          { label: "Make default", icon: "star", disabled: t.isDefault, onSelect: () => makeDefault(t) },
          { separator: true as const },
          { label: "Archive", icon: "archive", disabled: t.isDefault, onSelect: () => setArchived(t, true) },
        ]),
  ];
}
</script>

<template>
  <AppPage title="Report themes" description="How reports look: branding, colours, typography, layout and cover. Each engagement uses one theme. Delivered reports keep the version they were delivered with.">
    <template #actions>
      <Button variant="secondary" icon="upload" @click="fileInput?.click()">Import</Button>
      <input ref="fileInput" type="file" accept=".json,application/json" class="hidden" @change="importTheme" />
      <Button variant="primary" icon="plus" @click="creating = true">New theme</Button>
    </template>

    <Tabs v-model="tab" list-class="px-0!" :tabs="[{ label: 'Your themes', value: 'yours' }, { label: 'Browse', value: 'browse', count: waiting.length }]" />

    <ThemeMarket v-if="tab === 'browse'" @start="startFrom" @changed="again" />
    <template v-else>
    <div class="mt-4 mb-3 flex items-center justify-end">
      <Segmented v-model="view" size="xs" :options="[{ label: 'Active', value: 'active' }, { label: 'Archived', value: 'archived' }]" />
    </div>

    <div v-if="updatable.length > 1" role="status" class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-accent-soft px-4 py-3 text-sm text-ink-2">
      <Icon name="circle-arrow-up" :size="16" class="text-accent" />
      <p class="min-w-0 flex-1">{{ plural(updatable.length, "theme") }} have updates. Reports don't change until you publish them.</p>
      <Button size="sm" variant="secondary" @click="updatingAll = true">See what's new</Button>
    </div>

    <ul v-if="themes.length" class="divide-y divide-line border-y border-line">
      <li v-for="t in themes" :key="t.id" class="group flex items-center gap-4 py-3.5">
        <NuxtLink :to="`/settings/themes/${t.id}`" class="flex min-w-0 flex-1 items-center gap-4">
          <ThemeSwatch :primary="t.primary" :layout="t.coverLayout" />
          <div class="min-w-0">
            <p class="flex items-center gap-2 font-medium text-ink">
              <span class="[overflow-wrap:anywhere]">{{ t.name }}</span>
              <Badge v-if="t.isDefault" tone="accent">Default</Badge>
              <Badge v-if="t.usesCode" tone="muted">Code</Badge>
              <Badge v-if="t.unpublished && !t.archived" tone="warning">Unpublished changes</Badge>
              <Badge v-if="t.withdrawn" tone="danger" :title="t.withdrawn">Withdrawn</Badge>
            </p>
            <p class="line-clamp-2 text-xs text-muted [overflow-wrap:anywhere]">
              {{ t.description || (t.usesCode ? "Custom templates" : COVER_LAYOUT_META[t.coverLayout]?.label + " cover") }}
            </p>
          </div>
        </NuxtLink>
        <div class="hidden shrink-0 text-right text-xs text-muted sm:block">
          <p class="tabular-nums">{{ t.version ? `Version ${t.version.number}` : "Not published" }}</p>
          <p v-if="t.origin" class="max-w-48 truncate">{{ t.origin.name === t.name ? `From ${t.origin.publisher}` : `Based on ${t.origin.name}` }}</p>
          <p>{{ t.engagements ? `Used by ${plural(t.engagements, "engagement")}` : "Not used yet" }}</p>
        </div>
        <Button v-if="t.update && !t.archived" size="sm" variant="secondary" :aria-label="`Update ${t.name} to version ${t.update.version}`" @click="updating = t">Update to {{ t.update.version }}</Button>
        <Menu :items="menu(t)" placement="bottom-end">
          <Button variant="ghost" size="sm" square icon="ellipsis" aria-label="Theme actions" />
        </Menu>
      </li>
    </ul>
    <LoadFailed v-else-if="error" title="Couldn't load the themes" :again="refresh" />
    <EmptyState v-else-if="!pending" icon="palette" :title="showArchived ? 'No archived themes' : 'No themes yet'" :description="showArchived ? 'Archived themes are listed here.' : 'Create a theme to brand your reports.'">
      <Button v-if="!showArchived" variant="primary" icon="plus" @click="creating = true">New theme</Button>
    </EmptyState>

    <div v-if="waiting.length && !showArchived && !pending" class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-2">
      <p class="min-w-0">{{ listed(waiting.map((t) => t.name)) }} {{ waiting.length === 1 ? "comes" : "come" }} with {{ appName }} and {{ waiting.length === 1 ? "isn't" : "aren't" }} added yet.</p>
      <span class="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon="plus" :loading="addingAll" @click="addAll">{{ waiting.length === 1 ? "Add" : `Add all ${waiting.length}` }}</Button>
        <Button size="sm" variant="ghost" @click="tab = 'browse'">Look at {{ waiting.length === 1 ? "it" : "them" }}</Button>
      </span>
    </div>
    </template>

    <ThemeShare v-model:theme="sharing" />
    <ThemeUpdate v-if="updating" :id="updating.id" v-model:open="updateOpen" :name="updating.name" @updated="(r) => navigateTo({ path: `/settings/themes/${r.id}`, query: r.nothingNew ? {} : { compare: '1' } })" />
    <ThemeUpdates v-model:open="updatingAll" :themes="updatable" @updated="again" />

    <Dialog v-model:open="creating" title="New theme" size="md">
      <form class="flex flex-col gap-4" @submit.prevent="create">
        <TextField v-model="form.name" label="Name" placeholder="e.g. External consultancy" autofocus required />
        <Field label="Start from">
          <div class="grid grid-cols-2 gap-2">
            <button
              v-for="p in starts"
              :key="p.id"
              type="button"
              :aria-pressed="form.preset === p.id"
              :class="['rounded-sm border p-3 text-left transition-colors', form.preset === p.id ? 'border-accent bg-accent/5' : 'border-line hover:border-line-strong']"
              @click="form.preset = p.id"
            >
              <p class="text-sm font-medium text-ink">{{ p.name }}</p>
              <p class="mt-0.5 text-xs text-muted">{{ p.description }}</p>
            </button>
          </div>
        </Field>
      </form>
      <template #footer>
        <Button variant="ghost" @click="creating = false">Cancel</Button>
        <Button variant="primary" :disabled="!form.name.trim()" @click="create">Create theme</Button>
      </template>
    </Dialog>
  </AppPage>
</template>
