<script setup lang="ts">
import { NARRATIVE_FIELDS, OWASP_TOP10_2021, OWASP_API_TOP10_2023, SEVERITIES, SEVERITY_META, cweName, scoreCvss, type DocNode, type NarrativeField, type Severity } from "@flawtrail/core";
import { languageName } from "@flawtrail/i18n";
import { isMac } from "@flawtrail/ui";
import { onKeyStroke, useEventListener } from "@vueuse/core";
import type { Editor } from "@tiptap/core";

// One finding template: classification on the right, the four narrative
// parts a finding is written in on the left. Saving is explicit (Save or
// Ctrl+S): templates are reference text, edited deliberately.

interface TemplateDetail {
  id: string;
  title: string;
  category: string;
  severity: Severity;
  cvss: { vector: string; score: number; version: string } | null;
  cwe: string;
  cweName: string;
  owasp: string;
  tags: string[];
  language: string;
  archived: boolean;
  updatedAt: string;
  createdAt: string;
  usedBy: number;
  description: DocNode | null;
  impact: DocNode | null;
  steps: DocNode | null;
  recommendation: DocNode | null;
  references: string[];
}

const route = useRoute();
const id = String(route.params.id);
const { load } = useWorkspace();
const [{ data, error }] = await Promise.all([useFetch<TemplateDetail>(`/api/finding-templates/${id}`), load()]);
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 404, statusMessage: error.value.statusMessage ?? "That template doesn't exist.", fatal: true });
useHead({ title: () => `${data.value?.title ?? "Template"} · Finding templates` });

const { options: languageOptions } = await useLanguages();
const { can } = useMe();
const canEdit = computed(() => can("library.manage"));

// ── Form ────────────────────────────────────────────────────────────
interface Form {
  title: string;
  category: string;
  severity: Severity;
  cvssVector: string;
  cwe: string;
  owasp: string;
  tags: string;
  language: string;
  references: string[];
}
function toForm(t: TemplateDetail): Form {
  return { title: t.title, category: t.category, severity: t.severity, cvssVector: t.cvss?.vector ?? "", cwe: t.cwe, owasp: t.owasp, tags: t.tags.join(", "), language: t.language, references: [...t.references] };
}
const form = reactive<Form>(toForm(data.value!));
const base = ref<Form>(toForm(data.value!));
const tagList = (s: string) => [...new Set(s.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];
const refList = (r: string[]) => r.map((x) => x.trim()).filter(Boolean);

// Each narrative part is its own editor; we keep what it first emitted (the
// normalised stored text) to know whether it changed.
const EMPTY: DocNode = { type: "doc", content: [{ type: "paragraph" }] };
const initial = Object.fromEntries(NARRATIVE_FIELDS.map((f) => [f.key, (data.value![f.key] as DocNode | null) ?? EMPTY])) as Record<NarrativeField, DocNode>;
const editors: Partial<Record<NarrativeField, Editor>> = {};
const narrBase = reactive<Partial<Record<NarrativeField, string>>>({});
const narrNow = reactive<Partial<Record<NarrativeField, string>>>({});
function onNarrative(key: NarrativeField, doc: DocNode) {
  const json = JSON.stringify(doc);
  if (narrBase[key] === undefined) narrBase[key] = json;
  narrNow[key] = json;
}
const narrDirty = computed(() => NARRATIVE_FIELDS.filter((f) => narrBase[f.key] !== undefined && narrNow[f.key] !== narrBase[f.key]).map((f) => f.key));

const changed = computed(() => {
  const b = base.value;
  const out: Record<string, unknown> = {};
  if (form.title.trim() !== b.title) out.title = form.title.trim();
  if (form.category.trim() !== b.category) out.category = form.category.trim();
  if (form.severity !== b.severity) out.severity = form.severity;
  if (form.cvssVector.trim() !== b.cvssVector) out.cvssVector = form.cvssVector.trim();
  if (form.cwe.trim().replace(/^CWE-/i, "") !== b.cwe) out.cwe = form.cwe.trim();
  if (form.owasp !== b.owasp) out.owasp = form.owasp;
  if (tagList(form.tags).join() !== tagList(b.tags).join()) out.tags = tagList(form.tags);
  if (form.language !== b.language) out.language = form.language;
  if (refList(form.references).join("\n") !== refList(b.references).join("\n")) out.references = refList(form.references);
  return out;
});
const dirty = computed(() => Object.keys(changed.value).length > 0 || narrDirty.value.length > 0);

// ── Live checks ─────────────────────────────────────────────────────
const cvss = computed(() => (form.cvssVector.trim() ? scoreCvss(form.cvssVector.trim()) : null));
const cvssError = computed(() => (form.cvssVector.trim() && !cvss.value ? "Not a complete CVSS 3.1 or 4.0 base vector." : null));
const cvssHint = computed(() => (cvss.value && cvss.value.severity !== form.severity ? cvss.value.severity : null));
const cweValue = computed(() => form.cwe.trim().replace(/^CWE-/i, ""));
const cweError = computed(() => (cweValue.value && !/^\d{1,6}$/.test(cweValue.value) ? "Use a CWE number like 639." : null));
const cweHelp = computed(() => (cweValue.value && !cweError.value ? cweName(cweValue.value) || "Not in the common list, but you can still use it." : "The weakness behind the finding."));
const refErrors = computed(() => form.references.map((r) => (r.trim() && !/^https?:\/\/\S+$/i.test(r.trim()) ? "Use a full link starting with https://" : null)));
const titleError = computed(() => (!form.title.trim() ? "A template needs a title." : null));
const valid = computed(() => !cvssError.value && !cweError.value && !titleError.value && form.category.trim() && refErrors.value.every((e) => !e));

const owaspOptions = computed(() => [
  { label: "None", value: "" },
  ...OWASP_TOP10_2021.map((c) => ({ label: `${c.id}  ${c.name}`, value: c.id, description: "OWASP Top 10 (2021)" })),
  ...OWASP_API_TOP10_2023.map((c) => ({ label: `${c.id}  ${c.name}`, value: c.id, description: "OWASP API Security Top 10 (2023)" })),
]);

// ── Save ────────────────────────────────────────────────────────────
const saving = ref(false);
async function save() {
  if (!canEdit.value || !dirty.value || saving.value) return;
  if (!valid.value) {
    toast.error("Fix the highlighted fields first");
    return false;
  }
  saving.value = true;
  try {
    const body: Record<string, unknown> = { ...changed.value };
    for (const k of NARRATIVE_FIELDS.map((f) => f.key)) {
      const ed = editors[k];
      if (!ed) continue;
      const json = JSON.stringify(ed.getJSON());
      if (json !== narrBase[k]) body[k] = ed.isEmpty ? null : ed.getJSON();
    }
    const row = await api<TemplateDetail>(`/api/finding-templates/${id}`, { method: "PATCH", body });
    data.value = row;
    base.value = toForm(row);
    Object.assign(form, toForm(row));
    for (const k of NARRATIVE_FIELDS.map((f) => f.key)) {
      const ed = editors[k];
      if (ed) narrBase[k] = narrNow[k] = JSON.stringify(ed.getJSON());
    }
    toast.success("Template saved", { description: row.usedBy ? "Existing findings aren't changed." : undefined });
    void load(true);
    return true;
  } finally {
    saving.value = false;
  }
}
onKeyStroke((e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s", (e) => {
  e.preventDefault();
  void save();
});

// Leaving with unsaved changes asks first, in the page rather than a browser dialog.
const leaving = ref<((go: boolean) => void) | null>(null);
onBeforeRouteLeave(() => (dirty.value && canEdit.value ? new Promise<boolean>((resolve) => (leaving.value = resolve)) : true));
function settleLeave(choice: "save" | "discard" | "stay") {
  const resolve = leaving.value;
  leaving.value = null;
  if (!resolve) return;
  if (choice === "stay") return resolve(false);
  if (choice === "discard") return resolve(true);
  void save().then((ok) => resolve(ok === true));
}
const leaveOpen = computed({ get: () => !!leaving.value, set: (v) => !v && settleLeave("stay") });
useEventListener(import.meta.client ? window : null, "beforeunload", (e: BeforeUnloadEvent) => {
  if (dirty.value) e.preventDefault();
});

// ── Archive and delete ──────────────────────────────────────────────
async function setArchived(archived: boolean) {
  const row = await api<TemplateDetail>(`/api/finding-templates/${id}`, { method: "PATCH", body: { archived } });
  data.value = row;
  toast.success(archived ? "Template archived" : "Template restored", { description: archived ? "It is hidden from testers. Existing findings aren't changed." : undefined });
  void load(true);
}
const confirmDelete = ref(false);
async function removeForGood() {
  await api(`/api/finding-templates/${id}?hard=1`, { method: "DELETE" });
  confirmDelete.value = false;
  base.value = { ...form, tags: form.tags } as Form;
  for (const k of NARRATIVE_FIELDS.map((f) => f.key)) narrBase[k] = narrNow[k];
  toast.success(`Deleted ${data.value!.title}`);
  void load(true);
  await navigateTo("/library/templates");
}
const menu = computed(() => [
  data.value!.archived
    ? { label: "Restore", icon: "archive-restore", onSelect: () => setArchived(false) }
    : { label: "Archive", icon: "archive", description: "Hides it from testers", onSelect: () => setArchived(true) },
  { separator: true as const },
  {
    label: "Delete permanently",
    icon: "trash-2",
    danger: true,
    disabled: data.value!.usedBy > 0,
    description: data.value!.usedBy ? "Used by findings. Archive it instead" : undefined,
    onSelect: () => (confirmDelete.value = true),
  },
]);

function addReference() {
  form.references.push("");
  void nextTick(() => document.querySelector<HTMLInputElement>(`[data-ref-input="${form.references.length - 1}"] input`)?.focus());
}
const mobilePanel = ref<"content" | "classification">("content");
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="flex min-h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 max-sm:flex-wrap max-sm:gap-y-1 max-sm:py-1.5">
      <LinkButton variant="ghost" size="sm" icon="chevron-left" to="/library/templates">Finding templates</LinkButton>
      <template v-if="canEdit">
        <span class="hidden text-faint sm:inline" aria-hidden="true">/</span>
        <h1 class="min-w-0 truncate text-sm font-medium text-ink max-sm:sr-only">{{ data!.title }}</h1>
      </template>
      <Badge v-if="data!.archived" tone="muted">Archived</Badge>
      <span v-if="canEdit" role="status" class="ml-1 flex items-center gap-1.5 text-xs text-muted max-sm:order-last max-sm:ml-3 max-sm:w-full max-sm:pb-1">
        <template v-if="saving"><Spinner :size="11" />Saving</template>
        <template v-else-if="dirty"><span class="size-1.5 rounded-full bg-warning" />Unsaved changes</template>
        <template v-else>Saved {{ timeAgo(data!.updatedAt) }}</template>
      </span>
      <div v-if="canEdit" class="ml-auto flex items-center gap-1 max-sm:[&_button]:min-h-9 max-sm:[&_button]:min-w-9">
        <Menu :items="menu" placement="bottom-end">
          <Button variant="ghost" size="sm" square icon="ellipsis" aria-label="Template actions" />
        </Menu>
        <Tooltip :content="`Save (${isMac ? '⌘' : 'Ctrl'} S)`">
          <Button variant="primary" size="sm" :disabled="!dirty" :loading="saving" @click="save">Save</Button>
        </Tooltip>
      </div>
    </header>

    <div class="border-b border-line bg-panel px-4 py-2 md:hidden">
      <Segmented v-model="mobilePanel" full aria-label="Part of the template" :options="[{ value: 'content', label: 'Content' }, { value: 'classification', label: 'Classification' }]" />
    </div>
    <div class="flex min-h-0 flex-1">
      <!-- Narrative -->
      <div class="sk-scroll min-w-0 flex-1 overflow-y-auto" :class="mobilePanel !== 'content' && 'max-md:hidden'">
        <div class="mx-auto max-w-[860px] px-4 pb-20 pt-5 sm:px-6 xl:px-10 xl:pt-8">
          <h1 v-if="!canEdit" class="text-[1.5rem] font-semibold leading-tight tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">{{ data!.title }}</h1>
          <label v-if="canEdit" class="sr-only" for="tpl-title">Title</label>
          <textarea
            v-if="canEdit"
            id="tpl-title"
            v-model="form.title"
            rows="1"
            class="field-sizing-content w-full resize-none bg-transparent text-[1.5rem] font-semibold leading-tight tracking-[-0.015em] text-ink outline-none placeholder:text-faint"
            placeholder="Template title"
            :aria-invalid="!!titleError"
            :aria-describedby="titleError ? 'tpl-title-error' : undefined"
            @keydown.enter.prevent
          />
          <p v-if="titleError" id="tpl-title-error" class="mt-1 text-xs text-danger" role="alert">{{ titleError }}</p>
          <p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <SeverityBadge :severity="form.severity" :score="cvss?.score ?? null" />
            <span>{{ form.category || "No category" }}</span>
            <span v-if="data!.usedBy">Used in {{ plural(data!.usedBy, "finding") }}.{{ canEdit ? " Changes only apply to new findings." : "" }}</span>
            <span v-else>Not used in a finding yet.</span>
          </p>

          <section v-for="f in NARRATIVE_FIELDS" :key="f.key" class="mt-9">
            <div class="mb-2 flex items-baseline justify-between gap-3">
              <h2 class="text-sm font-semibold text-ink">{{ f.label }}</h2>
              <span v-if="narrDirty.includes(f.key)" class="text-2xs text-muted">Edited</span>
            </div>
            <div :class="['sk-tpl-narr', canEdit && 'rounded-sm border border-line bg-panel px-4 focus-within:border-accent']">
              <LocalEditor
                v-if="canEdit"
                :content="initial[f.key]"
                :lang="form.language"
                :numbered="false"
                :placeholder="f.placeholder"
                :label="f.label"
                compact
                @ready="(e: Editor) => (editors[f.key] = e)"
                @update="(d: DocNode) => onNarrative(f.key, d)"
              />
              <EngDocText v-else :doc="data![f.key]" empty="Not written." />
            </div>
          </section>
        </div>
      </div>

      <!-- Classification -->
      <aside class="sk-scroll w-full min-w-0 shrink-0 overflow-y-auto border-line md:w-[340px] md:border-l" :class="mobilePanel !== 'classification' && 'max-md:hidden'" aria-label="Classification">
        <dl v-if="!canEdit" class="flex flex-col gap-0.5 p-4 sm:px-5 sm:py-6">
          <div class="sk-fact"><dt>Severity</dt><dd class="flex items-center"><SeverityBadge :severity="data!.severity" /></dd></div>
          <div v-if="data!.cvss" class="sk-fact"><dt>CVSS</dt><dd class="sk-fact-text text-sm"><CvssBadge :cvss="data!.cvss" :rated="data!.severity" /><TechText :text="data!.cvss.vector" class="mt-0.5 block font-mono text-xs leading-5 text-muted" /></dd></div>
          <div v-if="data!.cwe" class="sk-fact"><dt>Weakness</dt><dd class="sk-fact-text text-sm text-ink-2"><span class="font-mono text-xs">CWE-{{ data!.cwe }}</span>{{ data!.cweName ? ` ${data!.cweName}` : "" }}</dd></div>
          <div v-if="data!.owasp" class="sk-fact"><dt>OWASP</dt><dd class="sk-fact-text text-sm text-ink-2">{{ owaspOptions.find((o) => o.value === data!.owasp)?.label ?? data!.owasp }}</dd></div>
          <div class="sk-fact"><dt>Category</dt><dd class="sk-fact-text text-sm text-ink-2">{{ data!.category || "None" }}</dd></div>
          <div v-if="data!.tags.length" class="sk-fact"><dt>Tags</dt><dd class="sk-fact-list"><FindingListField :values="data!.tags" variant="chips" /></dd></div>
          <div class="sk-fact"><dt>Language</dt><dd class="sk-fact-text text-sm text-ink-2">{{ languageName(data!.language) }}</dd></div>
          <div v-if="data!.references.length" class="sk-fact"><dt>References</dt><dd class="sk-fact-list"><FindingListField :values="data!.references" variant="links" /></dd></div>
        </dl>
        <fieldset v-else aria-label="Classification" class="flex min-w-0 flex-col gap-5 p-4 sm:px-5 sm:py-6">
          <Field label="Severity">
            <div class="grid grid-cols-5 gap-1 max-[360px]:grid-cols-3 max-md:[&>label]:min-h-10">
              <label
                v-for="s in SEVERITIES"
                :key="s"
                :title="SEVERITY_META[s].label"
                :class="[
                  'relative flex h-8 cursor-pointer items-center justify-center rounded-sm text-xs font-semibold transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-(--sk-focus)',
                  form.severity === s ? SEV_SOLID[s] : 'bg-sunken text-muted hover:text-ink',
                ]"
              >
                <input v-model="form.severity" type="radio" name="severity" :value="s" class="absolute inset-0 cursor-pointer appearance-none opacity-0" />
                {{ s === "info" ? "Info" : SEVERITY_META[s].label }}
              </label>
            </div>
          </Field>

          <div class="flex flex-col gap-1.5">
            <TextField v-model="form.cvssVector" label="CVSS base vector" input-class="font-mono text-xs" placeholder="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" :error="cvssError" />
            <div v-if="cvss" class="flex flex-wrap items-center gap-2 text-xs text-muted">
              <CvssBadge :cvss="cvss" />
              <span>scores as {{ SEVERITY_META[cvss.severity].label.toLowerCase() }}</span>
              <Button v-if="cvssHint" size="xs" variant="ghost" @click="form.severity = cvss.severity">Use {{ SEVERITY_META[cvss.severity].label }}</Button>
            </div>
            <p v-else-if="!cvssError" class="sk-help">Optional. Paste a CVSS 3.1 or 4.0 base vector to calculate the score.</p>
          </div>

          <TextField v-model="form.cwe" label="CWE" placeholder="639" input-class="font-mono text-xs" :error="cweError" :help="cweHelp" />
          <Select v-model="form.owasp" label="OWASP category" :options="owaspOptions" content-class="min-w-[min(340px,calc(100vw-1rem))]" />

          <div class="border-t border-line" />

          <TextField v-model="form.category" label="Category" placeholder="e.g. Access control" :error="form.category.trim() ? null : 'Choose a category.'" help="Used to group templates in the library." />
          <TextField v-model="form.tags" label="Tags" placeholder="headers, tls" help="Separate tags with commas." />
          <Field label="Language" help="Used for spelling and hyphenation.">
            <Select v-model="form.language" :options="languageOptions('reports', data!.language)" aria-label="Language" />
          </Field>

          <div class="border-t border-line" />

          <Field label="References" help="Advisories and guidance the report links to.">
            <div class="flex flex-col gap-1.5">
              <div v-for="(_, i) in form.references" :key="i" class="flex items-start gap-1" :data-ref-input="i">
                <TextField v-model="form.references[i]" size="sm" placeholder="https://" input-class="font-mono text-xs" class="min-w-0 flex-1" :error="refErrors[i]" :aria-label="`Reference ${i + 1}`" />
                <Button size="sm" variant="ghost" square icon="x" :aria-label="`Remove reference ${i + 1}`" @click="form.references.splice(i, 1)" />
              </div>
              <Button size="xs" variant="ghost" icon="plus" class="self-start" @click="addReference">Add reference</Button>
            </div>
          </Field>

          <p class="border-t border-line pt-4 text-xs text-muted">Created {{ fullDate(data!.createdAt) }}. Last saved {{ timeAgo(data!.updatedAt) }}.</p>
        </fieldset>
      </aside>
    </div>

    <Dialog v-model:open="leaveOpen" title="Save your changes?" size="sm">
      <p class="text-sm text-ink-2">This template has changes that aren't saved.</p>
      <template #footer>
        <Button variant="ghost" class="mr-auto" @click="settleLeave('discard')">Discard</Button>
        <Button variant="ghost" @click="settleLeave('stay')">Keep editing</Button>
        <Button variant="primary" @click="settleLeave('save')">Save and leave</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="confirmDelete" title="Delete template" size="sm">
      <p class="text-sm text-ink-2">Delete “{{ data!.title }}” permanently? It isn't used by any findings.</p>
      <template #footer>
        <Button variant="ghost" @click="confirmDelete = false">Cancel</Button>
        <Button variant="danger" @click="removeForGood">Delete</Button>
      </template>
    </Dialog>
  </div>
</template>

<style>
/* Template text runs the full width of its box: it is reference text, not a page. */
.sk-tpl-narr .sk-ed[data-compact] {
  width: 100%;
  background: transparent;
}
.sk-tpl-narr .sk-ed[data-compact] .sk-ed-content {
  width: 100%;
  max-width: 100%;
  padding: 0.75rem 0 1rem;
  min-height: 4.5rem;
}
</style>
