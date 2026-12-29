<script setup lang="ts">
// Roles are named sets of permissions. Where someone can use them is decided
// elsewhere: engagement membership for testers, system ownership for owners.

useHead({ title: "Roles" });

interface Role {
  id: string;
  key: string;
  name: string;
  description: string;
  permissions: string[];
  builtIn: boolean;
  agent: boolean;
  users: number;
}
interface Group {
  label: string;
  permissions: { key: string; label: string }[];
}
// What an agent's API key can ever do, whatever its role grants.
const AGENT_CAP = ["agent.submit", "imports.run"];

const { data, refresh } = mustLoad(await useFetch<{ roles: Role[]; groups: Group[] }>("/api/roles", { default: () => ({ roles: [], groups: [] }) }));
const route = useRoute();
const router = useRouter();
const selectedId = ref<string | null>(typeof route.query.role === "string" ? route.query.role : null);
const humans = computed(() => data.value.roles.filter((r) => !r.agent));
const selected = computed(() => data.value.roles.find((r) => r.id === selectedId.value) ?? humans.value[0] ?? data.value.roles[0] ?? null);
watch(selectedId, (id) => router.replace({ query: id ? { role: id } : {} }));
const agentRoles = computed(() => data.value.roles.filter((r) => r.agent));

const form = reactive({ name: "", description: "", permissions: [] as string[] });
watch(selected, (r) => r && Object.assign(form, { name: r.name, description: r.description, permissions: [...r.permissions] }), { immediate: true });
const dirty = computed(() => !!selected.value && (form.name !== selected.value.name || form.description !== selected.value.description || [...form.permissions].sort().join() !== [...selected.value.permissions].sort().join()));
const groups = computed(() =>
  selected.value?.agent ? data.value.groups.map((g) => ({ ...g, permissions: g.permissions.filter((p) => AGENT_CAP.includes(p.key)) })).filter((g) => g.permissions.length) : data.value.groups,
);

function toggle(p: string, on: boolean) {
  form.permissions = on ? [...new Set([...form.permissions, p])] : form.permissions.filter((x) => x !== p);
}
async function save() {
  // An agent role only ever holds what agents' keys can use.
  const permissions = selected.value?.agent ? form.permissions.filter((p) => AGENT_CAP.includes(p)) : form.permissions;
  await api(`/api/roles/${selected.value!.id}`, { method: "PATCH", body: { name: form.name.trim(), description: form.description.trim(), permissions } });
  await refresh();
  toast.success(`Saved ${form.name.trim()}`, { description: selected.value?.users ? `${plural(selected.value.users, "person", "people")} with this role have the change now.` : undefined });
}
async function create() {
  const r = await api<{ id: string }>("/api/roles", { method: "POST", body: { name: "New role", description: "", permissions: ["comments.write"] } });
  await refresh();
  selectedId.value = r.id;
}
const confirmDelete = ref(false);
async function remove() {
  const r = selected.value!;
  await api(`/api/roles/${r.id}`, { method: "DELETE" });
  confirmDelete.value = false;
  selectedId.value = null;
  await refresh();
  toast.success(`Deleted ${r.name}`);
}
</script>

<template>
  <AppPage title="Roles" description="A role is a set of permissions, and everyone has exactly one. Roles decide what people can do. Engagements and systems decide where.">
    <template #actions>
      <Button variant="secondary" icon="plus" @click="create">New role</Button>
    </template>

    <div class="grid gap-5 @[30rem]/page:grid-cols-[11rem_minmax(0,1fr)] @[50rem]/page:grid-cols-[14rem_minmax(0,1fr)] @[50rem]/page:gap-8">
      <nav aria-label="Roles" class="flex flex-col gap-4 @[30rem]/page:sticky @[30rem]/page:top-5 @[30rem]/page:self-start">
        <ul class="flex flex-col gap-0.5">
          <li v-for="r in humans" :key="r.id">
            <button
              type="button"
              :aria-current="selected?.id === r.id ? 'true' : undefined"
              :class="['flex w-full items-center justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-sm transition-colors', selected?.id === r.id ? 'bg-active text-ink' : 'text-ink-2 hover:bg-hover']"
              @click="selectedId = r.id"
            >
              <span class="truncate font-medium">{{ r.name }}</span>
              <span class="text-xs tabular-nums text-muted" :title="plural(r.users, 'person', 'people')">{{ r.users }}</span>
            </button>
          </li>
        </ul>
        <div v-if="agentRoles.length">
          <p class="mb-1 px-2.5 text-xs text-faint">For agents</p>
          <ul class="flex flex-col gap-0.5">
            <li v-for="r in agentRoles" :key="r.id">
              <button
                type="button"
                :aria-current="selected?.id === r.id ? 'true' : undefined"
                :class="['flex w-full items-center justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-sm transition-colors', selected?.id === r.id ? 'bg-active text-ink' : 'text-ink-2 hover:bg-hover']"
                @click="selectedId = r.id"
              >
                <span class="flex min-w-0 items-center gap-2 truncate font-medium"><Icon name="bot" :size="14" class="shrink-0 text-muted" />{{ r.name }}</span>
                <span class="text-xs tabular-nums text-muted" :title="plural(r.users, 'agent')">{{ r.users }}</span>
              </button>
            </li>
          </ul>
        </div>
      </nav>

      <form v-if="selected" class="flex min-w-0 flex-col gap-6" @submit.prevent="save">
        <div class="grid gap-3 @[45rem]/page:grid-cols-2">
          <TextField v-model="form.name" label="Name" :error="form.name.trim() ? null : 'Enter a name.'" />
          <TextField v-model="form.description" label="Description" placeholder="Who this role is for" />
        </div>
        <p v-if="selected.agent" class="flex items-start gap-2 rounded-sm bg-sunken px-3 py-2.5 text-sm text-ink-2">
          <Icon name="bot" :size="15" class="mt-0.5 shrink-0 text-muted" />
          This role is for agents. An agent works only through an API key or a connected app, and can at most submit to triage, write to the activity log, import scans and create engagements, whatever this role allows. Manage agents under Agents and API keys.
        </p>
        <div v-for="g in groups" :key="g.label" class="border-t border-line pt-4">
          <p class="mb-3 text-xs font-medium text-muted">{{ g.label }}</p>
          <div class="flex flex-col gap-3">
            <Switch v-for="p in g.permissions" :key="p.key" :model-value="form.permissions.includes(p.key)" :label="p.label" @update:model-value="(v: boolean) => toggle(p.key, v)" />
          </div>
        </div>
        <div class="flex items-center justify-between gap-2 border-t border-line pt-5">
          <Button v-if="!selected.builtIn" variant="ghost" icon="trash-2" class="text-danger" :disabled="selected.users > 0" :title="selected.users ? 'Give everyone with this role another role first' : undefined" @click="confirmDelete = true">Delete role</Button>
          <span v-else class="text-xs text-muted">Built-in role. You can change its permissions but not delete it.</span>
          <Button type="submit" variant="primary" :disabled="!dirty || !form.name.trim()">Save changes</Button>
        </div>
      </form>
    </div>

    <Dialog v-model:open="confirmDelete" title="Delete role" size="sm">
      <p class="text-sm text-ink-2">Delete the role “{{ selected?.name }}”? Nobody has this role.</p>
      <template #footer>
        <Button variant="ghost" @click="confirmDelete = false">Cancel</Button>
        <Button variant="danger" @click="remove">Delete</Button>
      </template>
    </Dialog>
  </AppPage>
</template>
