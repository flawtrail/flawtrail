<script setup lang="ts">
import { BUILTIN_COMPONENTS } from "@flawtrail/renderer";
import { STARTER_EXAMPLES } from "@flawtrail/renderer/custom";

// Components testers insert with {{ in findings and report sections.
// Built-ins ship with the platform (findings tables, severity charts, scope
// lists …); the organisation's own are small templates written in the
// component designer.

useHead({ title: "Components" });

interface ComponentRow {
  id: string;
  name: string;
  label: string;
  description: string;
  icon: string;
  inline: boolean;
  enabled: boolean;
  /** The plugin it comes with, while that is installed. */
  plugin: string | null;
  usedIn: number;
  updatedAt: string;
}
const { me, can } = useMe();
const canDescribe = computed(() => can("ai.use") && !!me.value?.ai?.enabled);
const starts = computed(() => [
  ...(canDescribe.value ? [{ id: "describe", label: "Describe it to the assistant", icon: "sparkles", description: "Describe what it should show, and AI writes it." }] : []),
  { id: "blank", label: "Blank component", icon: "file-text", description: "Starts with only a title." },
  ...STARTER_EXAMPLES,
]);
const canEdit = computed(() => can("components.manage"));
const { data: components, refresh } = mustLoad(await useFetch<ComponentRow[]>("/api/components", { default: () => [] }));
const { load } = useWorkspace();

const builtins = computed(() => BUILTIN_COMPONENTS.map((c) => ({ name: c.name, label: c.label, description: c.description, icon: c.icon, inline: c.inline, category: c.category })));

const search = ref("");
const term = computed(() => search.value.trim().toLowerCase());
const matches = (c: Pick<ComponentRow, "label" | "description" | "name">) =>
  [c.name, c.label, c.description].some((part) => part.toLowerCase().includes(term.value));
const owned = computed(() => components.value.filter(matches));
const standard = computed(() => builtins.value.filter(matches));
const pendingDelete = ref<ComponentRow | null>(null);
const iconTone: Record<string, string> = {
  briefcase: "bg-info-soft text-info", target: "bg-success-soft text-success",
  table: "bg-sev-low-soft text-sev-low-ink", milestone: "bg-warning-soft text-warning",
};
function iconFor(c: ComponentRow) {
  return c.icon && c.icon !== "puzzle" ? c.icon : STARTER_EXAMPLES.find((e) => e.name === c.name)?.icon || "puzzle";
}

// New component: blank or from a starter.
const creating = ref(false);
const form = reactive({ label: "", start: "blank" });
const slug = (label: string) =>
  label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/å/g, "a")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
const name = computed(() => slug(form.label));
const taken = (tag: string) => [...builtins.value, ...components.value].some((c) => c.name === tag);
const nameError = computed(() => {
  if (!form.label.trim()) return null;
  if (!name.value) return "Use a name that includes letters.";
  if (form.label.trim().length > 80) return "Use at most 80 characters.";
  if (taken(name.value)) return "This tag is in use. Choose another name.";
  return null;
});
let suggested = "";
function startFrom(id: string) {
  form.start = id;
  if (form.label && form.label !== suggested) return;
  const ex = STARTER_EXAMPLES.find((e) => e.id === id);
  suggested = ex?.label ?? "";
  for (let n = 2; ex && taken(slug(suggested)); n++) suggested = ex.label + " " + n;
  form.label = suggested;
}
const busy = ref(false);
async function create() {
  if (!name.value || nameError.value || busy.value) return;
  busy.value = true;
  try {
    const ex = STARTER_EXAMPLES.find((e) => e.id === form.start);
    const body = ex
      ? { name: name.value, label: form.label.trim(), icon: ex.icon, description: ex.description, inline: ex.inline, args: ex.args, template: ex.template, css: ex.css }
      : { name: name.value, label: form.label.trim(), description: "", inline: false, args: [{ key: "title", label: "Title", kind: "text", default: form.label.trim() }], template: `<section>\n  <h4>{{ title }}</h4>\n</section>`, css: "h4 { margin: 0; }" };
    const row = await api<{ id: string }>("/api/components", { method: "POST", body });
    creating.value = false;
    await load(true);
    await navigateTo(`/library/components/${row.id}${form.start === "describe" ? "?describe" : ""}`);
  } finally {
    busy.value = false;
  }
}
function openNew() {
  Object.assign(form, { label: "", start: "blank" });
  suggested = "";
  creating.value = true;
}
async function setEnabled(c: ComponentRow, enabled: boolean) {
  const full = await api<Record<string, unknown>>(`/api/components/${c.id}`);
  await api(`/api/components/${c.id}`, { method: "PUT", body: { ...full, enabled } });
  toast.success(enabled ? `${c.label} is turned on` : `${c.label} is turned off`, { description: enabled ? undefined : "Reports and findings that use it still show it." });
  await Promise.all([refresh(), load(true)]);
}
async function remove(c: ComponentRow) {
  await api(`/api/components/${c.id}`, { method: "DELETE" });
  pendingDelete.value = null;
  toast.success(`Deleted ${c.label}`);
  await Promise.all([refresh(), load(true)]);
}
/** A component of your own that starts as this one. */
async function copy(c: ComponentRow) {
  const full = await api<Record<string, unknown>>(`/api/components/${c.id}`);
  let n = 1;
  const label = () => `${c.label} copy${n > 1 ? ` ${n}` : ""}`;
  while (taken(slug(label()))) n++;
  const row = await api<{ id: string }>("/api/components", { method: "POST", body: { ...full, name: slug(label()), label: label(), enabled: true } });
  await load(true);
  await navigateTo(`/library/components/${row.id}`);
}
function rowMenu(c: ComponentRow) {
  if (c.plugin)
    return [
      { label: "View", icon: "eye", onSelect: () => navigateTo(`/library/components/${c.id}`) },
      { label: "Make a copy", icon: "copy", description: "To edit your own version", onSelect: () => copy(c) },
    ];
  return [
    { label: "Open designer", icon: "pencil-line", onSelect: () => navigateTo(`/library/components/${c.id}`) },
    c.enabled ? { label: "Turn off", icon: "eye-off", description: "Hides it from the picker", onSelect: () => setEnabled(c, false) } : { label: "Turn on", icon: "eye", onSelect: () => setEnabled(c, true) },
    { label: "Make a copy", icon: "copy", onSelect: () => copy(c) },
    { separator: true as const },
    { label: "Delete", icon: "trash-2", danger: true, disabled: c.usedIn > 0, description: c.usedIn ? "In use. Turn it off instead" : undefined, onSelect: () => (pendingDelete.value = c) },
  ];
}
</script>

<template>
  <PageBody width="lg">
    <PageHeader title="Components" description="Reusable sections and inline values for reports and findings. Type {{ in the editor to insert one.">
      <Button v-if="canEdit" variant="primary" icon="plus" @click="openNew">New component</Button>
    </PageHeader>

    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 class="flex items-center gap-2 text-base font-semibold text-ink">Your components <Badge tone="muted">{{ owned.length }}</Badge></h2>
      <label class="w-full sm:w-72">
        <span class="sr-only">Search all components</span>
        <TextField v-model="search" icon="search" type="search" placeholder="Search all components" />
      </label>
    </div>

    <section class="mb-9">
      <ul v-if="owned.length" class="grid gap-3 @xl/page:grid-cols-2 @4xl/page:grid-cols-3">
        <li v-for="c in owned" :key="c.id" :class="['sk-card group relative flex min-w-0 flex-col p-4 transition duration-150', canEdit && 'hover:border-accent/60 hover:shadow-sm focus-within:border-accent']">
          <div class="mb-3 flex items-center gap-2.5">
            <span :class="['grid size-10 shrink-0 place-items-center rounded-xl', iconTone[iconFor(c)] || 'bg-accent-soft text-accent']"><Icon :name="iconFor(c)" :size="20" /></span>
            <NuxtLink :to="canEdit ? `/library/components/${c.id}` : undefined" class="min-w-0 flex-1 font-semibold text-ink after:absolute after:inset-0 after:rounded-xl [overflow-wrap:anywhere]">
              {{ c.label }}
            </NuxtLink>
            <Badge v-if="c.plugin" tone="muted" :title="`Comes with the plugin ${c.plugin}`">Plugin</Badge>
            <Badge v-if="!c.enabled" tone="muted">Off</Badge>
            <Menu v-if="canEdit" :items="rowMenu(c)" placement="bottom-end">
              <Button size="sm" variant="ghost" square icon="ellipsis" class="relative -mr-1" :aria-label="'More options for ' + c.label" />
            </Menu>
          </div>
          <p class="mb-4 flex-1 text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{{ c.description || "No description" }}</p>
          <div class="flex items-center gap-2 border-t border-line pt-3 text-xs text-muted">
            <code class="min-w-0 flex-1 truncate font-mono text-[0.6875rem] text-ink-2">{{ c.name }}</code>
            <span class="shrink-0 rounded bg-sunken px-1.5 py-0.5">{{ c.inline ? "Inline" : "Block" }}</span>
            <span class="shrink-0">{{ c.usedIn ? plural(c.usedIn, "use") : "Unused" }}</span>
          </div>
        </li>
        <li v-if="canEdit && !term">
          <button type="button" class="flex size-full min-h-24 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong p-4 text-sm text-muted transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent" @click="openNew">
            <Icon name="plus" :size="20" />
            <span class="font-medium text-ink">Create from a starter</span>
            <span class="text-xs">{{ STARTER_EXAMPLES.length }} examples or a blank component</span>
          </button>
        </li>
      </ul>
      <p v-else-if="term" class="text-sm text-muted">No custom components match this search.</p>
      <EmptyState v-else icon="puzzle" title="No custom components yet" description="Create a shared building block from a starter or a blank template." compact />
    </section>

    <section>
      <h2 class="mb-2 flex items-center gap-2 text-base font-semibold text-ink">Built in <Badge tone="muted">{{ standard.length }}</Badge></h2>
      <p class="mb-2 text-sm text-muted">Use these in any report or finding, or add their tags to a custom template.</p>
      <ul v-if="standard.length" class="grid gap-x-8 @2xl/page:grid-cols-2">
        <li v-for="c in standard" :key="c.name" class="flex items-start gap-3 border-b border-line py-3">
          <span class="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-panel text-ink-2"><Icon :name="c.icon" :size="16" /></span>
          <div class="min-w-0">
            <p class="flex flex-wrap items-center gap-x-2 text-sm font-medium text-ink">
              {{ c.label }} <code class="select-all font-mono text-xs font-normal text-muted">&lt;{{ c.name }} /&gt;</code>
            </p>
            <p class="mt-0.5 text-xs leading-relaxed text-muted">{{ c.description }}</p>
          </div>
        </li>
      </ul>
      <p v-else class="text-sm text-muted">No built-in components match this search.</p>
    </section>

    <Dialog :open="!!pendingDelete" title="Delete component?" size="sm" @update:open="(v) => { if (!v) pendingDelete = null }">
      <p class="text-sm text-ink-2">This permanently removes {{ pendingDelete?.label }} from the library.</p>
      <template #footer>
        <Button variant="ghost" @click="pendingDelete = null">Cancel</Button>
        <Button variant="danger" @click="pendingDelete && remove(pendingDelete)">Delete</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="creating" title="New component" size="lg">
      <form class="flex flex-col gap-4" @submit.prevent="create">
        <TextField v-model="form.label" label="Name" placeholder="e.g. Risk matrix" autofocus :error="nameError" :help="name ? `Inserted as {{${name}}}` : 'Testers search for it by this name.'" />
        <Field label="Start from">
          <div class="grid gap-2 sm:grid-cols-2">
            <button
              v-for="o in starts"
              :key="o.id"
              type="button"
              :class="['rounded-sm border px-3 py-2.5 text-left transition-colors', form.start === o.id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover']"
              :aria-pressed="form.start === o.id"
              @click="startFrom(o.id)"
            >
              <p class="flex items-center gap-2 text-sm font-medium text-ink"><Icon :name="o.icon" :size="15" class="text-accent" />{{ o.label }}<Icon v-if="o.id === form.start" name="check" :size="15" class="ml-auto text-accent" /></p>
              <p class="mt-0.5 text-xs text-muted">{{ o.description }}</p>
            </button>
          </div>
        </Field>
      </form>
      <template #footer>
        <Button variant="ghost" @click="creating = false">Cancel</Button>
        <Button variant="primary" :loading="busy" :disabled="!name || !!nameError" @click="create">Create and open</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
