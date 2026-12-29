<script setup lang="ts">
import { SEVERITIES, SEVERITY_META, markdownToBlocks } from "@flawtrail/core";
import { Button, Dialog, Icon, Select, TextField } from "@flawtrail/ui";

// A new finding: blank (title and severity, the rest in the editor, with the
// text of an earlier one about the same thing if they want it), or from a
// library template (its write-up, CVSS, CWE and references come along). A lead
// brings its text, and is done once there is a finding of it.
const props = defineProps<{ engagementId: string; systems: { id: string; key: string; name: string }[]; lead?: { id: string; body: string } | null }>();
const mode = defineModel<"blank" | "template" | null>("mode", { default: null });
const open = computed({ get: () => !!mode.value, set: (v) => !v && (mode.value = null) });

const { refresh } = useEngagement();
const { data: ws, load, searchTerms } = useWorkspace();
const title = ref("");
const severity = ref<string>("medium");
const systemId = ref<string>("none");
const earlierId = ref<string | null>(null);
const query = ref("");
const active = ref(0);
const saving = ref(false);
const error = ref<string | null>(null);

watch(mode, async (m) => {
  if (!m) return;
  title.value = props.lead?.body.split("\n")[0]!.trim().slice(0, 300) ?? "";
  severity.value = "medium";
  earlierId.value = null;
  systemId.value = props.systems.length === 1 ? props.systems[0]!.id : "none";
  query.value = "";
  active.value = 0;
  error.value = null;
  if (m === "template") await load().catch(() => (error.value = "Couldn't load the templates. Close this and try again."));
});

const sevOptions = SEVERITIES.map((s) => ({ value: s, label: SEVERITY_META[s].label }));
const systemOptions = computed(() => [{ value: "none", label: "No system" }, ...props.systems.map((s) => ({ value: s.id, label: `${s.key}  ${s.name}` }))]);

const matches = computed(() => {
  const q = query.value.trim().toLowerCase();
  const all = ws.value?.templates ?? [];
  const terms = searchTerms(q);
  return q ? all.filter((t) => terms.some((s) => t.title.toLowerCase().includes(s)) || t.category.toLowerCase().includes(q)) : all;
});
const groups = computed(() => {
  const by = new Map<string, typeof matches.value>();
  for (const t of matches.value) by.set(t.category || "Other", [...(by.get(t.category || "Other") ?? []), t]);
  return [...by.entries()].map(([category, items]) => ({ category, items }));
});
const flat = computed(() => groups.value.flatMap((g) => g.items));
watch(query, () => (active.value = 0));
function move(d: number) {
  if (!flat.value.length) return;
  active.value = (active.value + d + flat.value.length) % flat.value.length;
  nextTick(() => document.querySelector(`[data-template-index="${active.value}"]`)?.scrollIntoView({ block: "nearest" }));
}

async function create(templateId?: string) {
  if (saving.value) return;
  if (!templateId && !title.value.trim()) return;
  saving.value = true;
  error.value = null;
  try {
    const r = await api<{ id: string; number: number }>(`/api/engagements/${props.engagementId}/findings`, {
      method: "POST",
      quiet: true,
      body: { ...(templateId ? { templateId } : { title: title.value, severity: severity.value, earlierId: earlierId.value ?? undefined, ...(props.lead && { description: { type: "doc", content: markdownToBlocks(props.lead.body) } }) }), systemId: systemId.value === "none" ? null : systemId.value },
    });
    // The finding is there, so what goes wrong here is only said.
    if (props.lead) await api(`/api/notes/${props.lead.id}`, { method: "PATCH", body: { findingId: r.id } }).catch(() => {});
    mode.value = null;
    void refresh();
    toast.success(`Created F-${String(r.number).padStart(2, "0")}`);
    await navigateTo(`/engagements/${props.engagementId}/findings/${r.id}`);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="mode === 'template' ? 'New finding from a template' : 'New finding'" :description="mode === 'template' ? 'Copies the template\'s text, CVSS vector, CWE and references. Adapt them to what you found.' : lead ? 'Creates a draft with the text of the lead, and marks the lead as done.' : 'Creates a draft that you write in the editor.'" :size="mode === 'template' ? 'lg' : 'md'">
    <form v-if="mode === 'blank'" class="flex flex-col gap-4" @submit.prevent="create()">
      <TextField v-model="title" label="Title" placeholder="e.g. Any merchant can refund another merchant's payments" autofocus required />
      <div class="grid gap-3 sm:grid-cols-2">
        <Select v-model="severity" label="Severity" :options="sevOptions" />
        <Select v-model="systemId" label="System" :options="systemOptions" />
      </div>
      <FindingEarlierPick v-model="earlierId" :engagement-id="engagementId" :title="title" :system-id="systemId === 'none' ? null : systemId" />
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <button type="submit" class="hidden" />
    </form>
    <div v-else-if="mode === 'template'" class="flex flex-col gap-3">
      <div class="flex flex-col gap-3 sm:flex-row">
        <TextField
          v-model="query"
          icon="search"
          placeholder="Search templates"
          autofocus
          class="flex-1"
          aria-label="Search templates"
          :choices="flat.length ? { list: 'new-finding-templates', active: `new-finding-template-${active}` } : {}"
          @keydown.down.prevent="move(1)"
          @keydown.up.prevent="move(-1)"
          @enter="flat[active] && create(flat[active]!.id)"
        />
        <Select v-if="systems.length" v-model="systemId" :options="systemOptions" class="sm:w-56" aria-label="System" />
      </div>
      <div v-if="flat.length" id="new-finding-templates" class="sk-scroll -mx-1 max-h-[46vh] overflow-y-auto px-1" role="listbox" aria-label="Finding templates">
        <div v-for="g in groups" :key="g.category" role="group" :aria-label="g.category" class="group/part">
          <p class="sticky top-0 z-10 bg-raised px-2 pb-1 pt-3 text-xs font-medium text-muted group-first/part:pt-1" aria-hidden="true">{{ g.category }}</p>
          <button
            v-for="t in g.items"
            :id="`new-finding-template-${flat.indexOf(t)}`"
            :key="t.id"
            type="button"
            tabindex="-1"
            role="option"
            :data-template-index="flat.indexOf(t)"
            :aria-selected="flat.indexOf(t) === active"
            class="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm text-ink hover:bg-hover aria-selected:bg-active aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-(--sk-focus)"
            :disabled="saving"
            @mousemove="active = flat.indexOf(t)"
            @click="create(t.id)"
          >
            <SeverityBadge :severity="t.severity" variant="square" />
            <span class="min-w-0 flex-1 truncate">{{ t.title }}</span>
            <Icon v-if="flat.indexOf(t) === active" name="corner-down-left" :size="13" class="text-faint" />
          </button>
        </div>
      </div>
      <p v-else-if="!error" role="status" class="px-2 py-8 text-center text-sm text-muted">
        {{ ws?.templates.length ? "No template matches. Start a blank finding instead." : "The library has no finding templates yet." }}
      </p>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </div>
    <template v-if="mode === 'blank'" #footer>
      <Button variant="ghost" @click="mode = null">Cancel</Button>
      <Button variant="primary" :loading="saving" :disabled="!title.trim()" @click="create()">Create finding</Button>
    </template>
  </Dialog>
</template>
