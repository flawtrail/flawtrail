<script setup lang="ts">
import { BUILTIN_COMPONENT_NAMES, SAMPLE_META, SAMPLE_REPORT_DATA, reportText, type ComponentArg, type ThemeTokens } from "@flawtrail/core";
import { languageName, pieces } from "@flawtrail/i18n";
import { BUILTIN_COMPONENTS, ComponentHost, DocumentRoot, createRenderContext } from "@flawtrail/renderer";
import { HELPER_NAMES, METHOD_NAMES, SCOPE_REFERENCE, TEMPLATE_REFERENCE, buildComponentRegistry, compileCustomTemplate } from "@flawtrail/renderer/custom";
import { onKeyStroke, refDebounced, useEventListener } from "@vueuse/core";
import type { CodeError } from "@flawtrail/ui";
import { ComponentPropsForm } from "@flawtrail/editor";

// The component designer: template, CSS and properties on the left, a live
// preview (in a real report theme, over a sample engagement's findings) or
// the template reference on the right. The template compiles in the browser
// as you type; saving compiles it again on the server, and every report,
// finding and template that uses the component shows the change.

definePageMeta({ fullBleed: true });

interface ComponentFull {
  id: string;
  name: string;
  label: string;
  description: string;
  icon: string;
  inline: boolean;
  enabled: boolean;
  template: string;
  css: string;
  args: ComponentArg[];
  /** The plugin it comes with, while that is installed. */
  plugin: string | null;
  usedIn: number;
  updatedAt: string;
}
const route = useRoute();
const id = String(route.params.id);
const { data, error } = await useFetch<ComponentFull>(`/api/components/${id}`);
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 404, statusMessage: error.value.statusMessage ?? "That component doesn't exist.", fatal: true });
const { me, can } = useMe();
const canEdit = computed(() => can("components.manage") && !data.value?.plugin);
const { data: ws, load } = useWorkspace();
await load();

type Draft = Pick<ComponentFull, "name" | "label" | "description" | "icon" | "inline" | "enabled" | "template" | "css" | "args">;
function pick(c: ComponentFull): Draft {
  return { name: c.name, label: c.label, description: c.description, icon: c.icon, inline: c.inline, enabled: c.enabled, template: c.template, css: c.css, args: JSON.parse(JSON.stringify(c.args)) as ComponentArg[] };
}
const draft = reactive<Draft>(pick(data.value!));
const savedJson = ref(JSON.stringify(draft));
const dirty = computed(() => JSON.stringify(draft) !== savedJson.value);
useHead({ title: () => `${draft.label || "Component"} · Components` });

// ---- Compile as you type ----
const template = refDebounced(toRef(draft, "template"), 200);
const otherCustom = computed(() => (ws.value?.components ?? []).filter((c) => c.id !== id));
const names = computed(() => [...BUILTIN_COMPONENT_NAMES, ...otherCustom.value.map((c) => c.name), draft.name]);
const compiled = computed(() => compileCustomTemplate(template.value, { componentNames: names.value }));
const errors = computed<CodeError[]>(() => (compiled.value.ok ? [] : compiled.value.errors.map((e) => ({ line: e.line, column: e.column, message: e.message }))));
const serverErrors = ref<CodeError[]>([]);
watch(() => draft.template, () => (serverErrors.value = []));
const allErrors = computed(() => (errors.value.length ? errors.value : serverErrors.value));
// The preview keeps showing the last template that compiled.
const lastGood = ref(draft.template);
watchEffect(() => {
  if (compiled.value.ok) lastGood.value = template.value;
});

// ---- Preview ----
const themeId = useCookie<string>("sk-cmp-theme", { default: () => "" });
const previewThemeId = computed(() => (ws.value?.themes.some((t) => t.id === themeId.value) ? themeId.value : (ws.value?.themes.find((t) => t.isDefault)?.id ?? ws.value?.themes[0]?.id ?? "")));
const { data: theme } = await useFetch<{ published: ThemeTokens | null; draft: ThemeTokens }>(() => `/api/themes/${previewThemeId.value}`, { immediate: !!previewThemeId.value, watch: [previewThemeId] });
const lang = ref("en");
const registry = computed(() =>
  buildComponentRegistry(BUILTIN_COMPONENTS, [...otherCustom.value, { ...draft, template: lastGood.value, args: draft.args }]),
);
// Components show engagement fields (the report's properties).
const engagementFields = computed(() => (ws.value?.fields ?? []).filter((f) => f.entity === "engagement"));
const sampleFields = computed(() => Object.fromEntries(engagementFields.value.map((f) => [f.key, f.type === "number" ? 42 : f.type === "date" ? new Date().toISOString().slice(0, 10) : f.type === "select" ? (f.options[0] ?? "") : f.type === "boolean" ? true : f.label])));
const ctx = computed(() =>
  createRenderContext({
    tokens: theme.value?.published ?? theme.value?.draft ?? undefined,
    meta: { ...SAMPLE_META, language: lang.value, fields: sampleFields.value },
    report: SAMPLE_REPORT_DATA,
    fieldDefs: engagementFields.value,
    components: registry.value,
    mode: "preview",
  }),
);
const tryProps = ref<Record<string, unknown>>({});
// Drop preview overrides when the property's key or type changes.
watch(() => draft.args.map((a) => [a.key, a.kind] as const), (args, previous) => {
  tryProps.value = Object.fromEntries(Object.entries(tryProps.value).filter(([key]) =>
    args.some(([k, type]) => k === key && previous.some(([p, old]) => p === k && type === old)),
  ));
});
const mobilePreview = ref(false);
const showFields = ref(true);
const example = SAMPLE_REPORT_DATA;
const sampleValues = [
  ["report.engagement.title", example.engagement.title],
  ["report.engagement.lead", example.engagement.lead],
  ["report.findings.length", example.findings.length],
  ["report.systems.length", example.systems.length],
  ["report.scope.length", example.scope.length],
] as const;
const pane = useCookie<"preview" | "reference">("sk-cmp-pane", { default: () => "preview" });
const tab = ref<"template" | "css" | "properties" | "details">("template");

// ---- Completions ----
const templateCompletions = computed(() => [
  ...draft.args.map((a) => ({ label: a.key, type: "variable", detail: a.kind, info: a.label })),
  ...SCOPE_REFERENCE.map((s) => ({ label: s.name.split(" ")[0]!, type: "variable", info: s.description })),
  ...HELPER_NAMES.map((h) => ({ label: h, type: "function" })),
  ...METHOD_NAMES.map((m) => ({ label: m, type: "method" })),
  ...names.value.filter((n) => n !== draft.name).map((n) => ({ label: n, type: "type", detail: "component" })),
]);
const CSS_VARS = ["--d-primary", "--d-secondary", "--d-accent", "--d-text", "--d-heading", "--d-muted", "--d-border", "--d-surface", "--d-bg", "--d-link", "--d-info", "--d-success", "--d-warning", "--d-danger", "--d-radius", "--d-font-body", "--d-font-heading", "--d-font-mono", "--d-size", "--d-table-head-bg", "--d-table-head-ink", "--d-table-border", "--d-table-stripe", "--d-sev-critical", "--d-sev-high", "--d-sev-medium", "--d-sev-low", "--d-sev-info"];
const cssCompletions = CSS_VARS.map((v) => ({ label: `var(${v})`, type: "constant" }));

// ---- Assistant ----
type Written = Pick<Draft, "description" | "inline" | "args" | "template" | "css">;
const canAsk = computed(() => canEdit.value && can("ai.use") && !!me.value?.ai?.enabled);
const asking = ref(route.query.describe !== undefined);
const written = (): Written => ({ description: draft.description, inline: draft.inline, args: JSON.parse(JSON.stringify(draft.args)) as ComponentArg[], template: draft.template, css: draft.css });
// A proposal goes into the unsaved draft; this puts back what was there.
let before: Written | null = null;
function propose(c: Written) {
  before = written();
  Object.assign(draft, c);
  tryProps.value = {};
  pane.value = "preview";
}
function discardProposal() {
  if (before) Object.assign(draft, before);
  before = null;
}

// ---- Save ----
const saving = ref(false);
async function save() {
  if (!canEdit.value || saving.value || !dirty.value) return;
  const current = compileCustomTemplate(draft.template, { componentNames: names.value });
  if (!current.ok) {
    mobilePreview.value = false;
    tab.value = "template";
    toast.error("Fix the template first", { description: current.errors[0]!.message });
    return;
  }
  const snapshot = JSON.stringify(draft);
  saving.value = true;
  try {
    const row = await $fetch<ComponentFull>(`/api/components/${id}`, { method: "PUT", body: JSON.parse(snapshot) });
    savedJson.value = snapshot;
    data.value = { ...data.value!, ...row, usedIn: data.value!.usedIn };
    await load(true);
    toast.success("Saved", { description: data.value!.usedIn ? `${plural(data.value!.usedIn, "place")} that use it show the change.` : undefined });
  } catch (e) {
    const d = (e as { data?: { data?: { errors?: { line: number; column: number; message: string }[] } } }).data?.data;
    if (d?.errors && JSON.stringify(draft) === snapshot) {
      mobilePreview.value = false;
      serverErrors.value = d.errors;
      tab.value = "template";
    }
    toast.error(errorMessage(e, "The component couldn't be saved."));
  } finally {
    saving.value = false;
  }
}
function revert() {
  tryProps.value = {};
  serverErrors.value = [];
  Object.assign(draft, pick(data.value!));
}
onKeyStroke(["s", "S"], (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  void save();
});

// ---- Leaving with unsaved changes ----
const confirmLeave = ref(false);
let leaveTo: string | null = null;
let allowLeave = false;
onBeforeRouteLeave((to) => {
  if (!dirty.value || allowLeave) return true;
  leaveTo = to.fullPath;
  confirmLeave.value = true;
  return false;
});
function leave() {
  allowLeave = true;
  confirmLeave.value = false;
  if (leaveTo) void navigateTo(leaveTo);
}
if (import.meta.client) {
  useEventListener(window, "beforeunload", (e: BeforeUnloadEvent) => {
    if (dirty.value) e.preventDefault();
  });
}
const placement = computed({ get: () => (draft.inline ? "inline" : "block"), set: (v: string) => (draft.inline = v === "inline") });

const ICONS = ["puzzle", "hash", "gauge", "chart-column", "chart-line", "chart-pie", "table", "list", "users", "user-round", "shield-alert", "target", "flag", "calendar", "clock", "quote", "badge-check", "circle-check", "star", "tag", "briefcase", "building-2", "leaf", "zap", "scale", "trending-up", "map-pin", "mail", "link", "file-text", "layers", "milestone", "activity", "percent", "award"];
const insert = (key: string) => editorRef.value?.insert("{{ " + key + " }}");
const editorRef = ref<{ insert: (text: string) => void; goTo: (line: number, column?: number) => void } | null>(null);
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="flex min-h-14 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 sm:px-5 max-sm:flex-wrap max-sm:gap-y-1 max-sm:py-1.5">
      <LinkButton variant="ghost" size="sm" icon="chevron-left" to="/library/components" class="max-sm:-ml-3">Components</LinkButton>
      <span class="hidden text-faint sm:inline">/</span>
      <div class="flex min-w-0 items-center gap-2 max-sm:order-last max-sm:w-full max-sm:pb-1">
        <span class="grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
          <Icon :name="draft.icon || 'puzzle'" :size="15" />
        </span>
        <span class="min-w-0 text-sm font-semibold text-ink [overflow-wrap:anywhere] sm:truncate">{{ draft.label || "Untitled" }}</span>
        <Badge tone="muted">{{ draft.inline ? "Inline" : "Block" }}</Badge>
        <Badge v-if="!draft.enabled" tone="muted">Off</Badge>
      </div>
      <span role="status" class="ml-1 hidden shrink-0 items-center gap-1.5 text-xs text-muted sm:flex">
        <template v-if="allErrors.length"><Icon name="circle-alert" :size="13" class="text-danger" />{{ plural(allErrors.length, "error") }}</template>
        <template v-else-if="saving">Saving…</template>
        <template v-else-if="dirty"><span class="size-1.5 rounded-full bg-attention" />Unsaved changes</template>
        <template v-else>Saved {{ timeAgo(data!.updatedAt) }}</template>
      </span>
      <div class="ml-auto flex items-center gap-1.5">
        <Button class="max-lg:size-9 lg:hidden" size="sm" variant="secondary" square :icon="mobilePreview ? 'pencil-line' : 'eye'" :aria-label="mobilePreview ? 'Back to editor' : 'Show preview'" :pressed="mobilePreview" @click="mobilePreview = !mobilePreview" />
        <span v-if="data!.usedIn" class="mr-2 hidden text-xs text-muted md:inline">Used in {{ plural(data!.usedIn, "place") }}</span>
        <Button v-if="canAsk" size="sm" variant="ghost" icon="sparkles" :pressed="asking" @click="asking = !asking">Describe</Button>
        <Button v-if="dirty && canEdit" size="sm" variant="ghost" :disabled="saving" @click="revert">Revert</Button>
        <Button v-if="canEdit" size="sm" variant="primary" :disabled="!dirty || !!errors.length" :loading="saving" shortcut="Mod+S" @click="save">Save</Button>
      </div>
    </header>
    <p v-if="data!.plugin" class="flex items-center gap-2 border-b border-line bg-sunken px-3 py-2 text-sm text-ink-2 sm:px-5">
      <Icon name="blocks" :size="15" class="shrink-0 text-muted" />This comes with the plugin {{ data!.plugin }} and changes with it. To change it yourself, make a copy from the list of components.
    </p>

    <div class="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div class="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <!-- Source -->
        <section class="flex min-h-0 min-w-0 flex-1 flex-col border-line bg-panel lg:border-r" :class="mobilePreview && 'max-lg:hidden'">
          <Tabs
            v-model="tab"
            class="shrink-0"
            list-class="sm:px-5 sm:gap-6 sm:[&>button]:h-12 max-sm:gap-3 max-sm:[&>button]:text-xs"
            :tabs="[
              { label: 'Template', value: 'template', count: allErrors.length || undefined },
              { label: 'CSS', value: 'css' },
              { label: 'Properties', value: 'properties', count: draft.args.length || undefined },
              { label: 'Details', value: 'details' },
            ]"
          />
          <div class="sk-scroll min-h-0 flex-1 overflow-y-auto">
            <div v-show="tab === 'template'" class="flex h-full min-h-[21rem] flex-col gap-3 p-3 sm:p-5">
              <div class="flex flex-wrap items-center gap-2">
                <code class="mr-auto max-w-full truncate font-mono text-xs text-muted">{{ draft.name }}.vue</code>
                <span v-if="!allErrors.length" class="flex items-center gap-1.5 text-xs font-medium text-success"><Icon name="circle-check" :size="14" />Valid template</span>
              </div>
              <CodeEditor
                ref="editorRef"
                v-model="draft.template"
                language="vue"
                :errors="allErrors"
                :completions="templateCompletions"
                :readonly="!canEdit"
                aria-label="Template"
                min-height="11rem"
                class="flex-1"
              />
              <ul v-if="allErrors.length" class="flex flex-col gap-1">
                <li v-for="(e, i) in allErrors" :key="i">
                  <button type="button" class="flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-hover" @click="editorRef?.goTo(e.line, e.column)">
                    <Icon name="circle-alert" :size="14" class="mt-0.5 shrink-0 text-danger" />
                    <span class="text-ink-2"><span class="font-mono text-xs text-muted">Line {{ e.line }}</span> {{ e.message }}</span>
                  </button>
                </li>
              </ul>
              <div v-if="canEdit && draft.args.length" class="flex flex-wrap items-center gap-1.5">
                <span class="mr-1 text-xs text-muted">Insert property</span>
                <button v-for="arg in draft.args" :key="arg.key" type="button"
                  class="max-w-full truncate rounded-md bg-accent-soft px-2 py-1 font-mono text-xs text-accent hover:ring-1 hover:ring-accent"
                  :title="'Insert ' + arg.label + ' at cursor'" @click="insert(arg.key)">{{ arg.key }}</button>
              </div>
              <section class="rounded-xl border border-line">
                <button type="button" class="flex w-full items-center gap-2 rounded-xl px-3 py-3 text-sm font-medium hover:bg-hover" :aria-expanded="showFields" @click="showFields = !showFields">
                  <Icon name="layers" :size="15" class="text-accent" />Sample report data
                  <span class="ml-auto font-mono text-xs text-muted">{{ example.engagement.code }}</span>
                  <Icon :name="showFields ? 'chevron-up' : 'chevron-down'" :size="14" class="text-muted" />
                </button>
                <div v-if="showFields" class="border-t border-line p-2">
                  <button v-for="[key, value] in sampleValues" :key="key" type="button"
                    :title="'Insert ' + key + ' at cursor'" :disabled="!canEdit" @click="insert(key)"
                    class="group flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-md px-2 py-1.5 text-left text-xs enabled:hover:bg-hover">
                    <code class="font-mono text-ink-2">{{ key }}</code>
                    <span class="ml-auto flex items-center gap-3 text-muted">{{ value }}<Icon v-if="canEdit" name="plus" :size="13" class="text-faint group-hover:text-accent" /></span>
                  </button>
                </div>
              </section>
            </div>
            <div v-show="tab === 'css'" class="flex h-full min-h-[24rem] flex-col gap-2 p-4">
              <CodeEditor v-model="draft.css" language="css" :completions="cssCompletions" :readonly="!canEdit" aria-label="CSS" min-height="20rem" class="flex-1" />
              <p class="text-xs text-muted">Rules apply inside this component only. Use the theme’s colours, such as var(--d-primary) or var(--d-sev-high), so the component follows each report’s theme. Remote URLs and @import are removed.</p>
            </div>
            <div v-if="tab === 'properties'" class="max-w-3xl p-4 sm:p-5">
              <p class="mb-4 text-sm text-muted">Define the fields people can edit when they insert this component. Try out their values in Preview.</p>
              <ArgsEditor v-model="draft.args" :field-defs="engagementFields" />
            </div>
            <div v-if="tab === 'details'" class="flex max-w-xl flex-col gap-4 p-5">
              <TextField v-model="draft.label" label="Name" size="sm" />
              <TextField
                v-model="draft.name"
                label="Tag"
                size="sm"
                input-class="font-mono text-xs"
                :disabled="data!.usedIn > 0"
                :help="data!.usedIn ? 'Reports and findings use this component by its tag, so it can’t change. Change the name instead.' : `Testers type {{${draft.name}}} to insert it.`"
              />
              <TextArea v-model="draft.description" label="Description" :rows="2" placeholder="What it shows, in one sentence. Testers see this in the picker." />
              <Field label="Placement">
                <Segmented v-model="placement" :options="[{ label: 'Block', value: 'block' }, { label: 'Inline, in a sentence', value: 'inline' }]" size="xs" />
              </Field>
              <Field label="Icon">
                <div class="grid grid-cols-6 gap-1 sm:grid-cols-9">
                  <button
                    v-for="i in ICONS"
                    :key="i"
                    type="button"
                    :aria-label="i"
                    :class="['grid size-8 place-items-center rounded-sm transition-colors', draft.icon === i ? 'bg-active text-ink' : 'text-muted hover:bg-hover']"
                    @click="draft.icon = i"
                  >
                    <Icon :name="i" :size="15" />
                  </button>
                </div>
              </Field>
              <Switch v-model="draft.enabled" label="Testers can insert it" help="Turned off, it stays where it is already used but leaves the picker." />
            </div>
          </div>
        </section>

        <!-- Preview / reference -->
        <aside class="flex min-h-0 w-full shrink-0 flex-col border-line max-lg:flex-1 lg:w-[46%] xl:w-[45%]" :class="!mobilePreview && 'max-lg:hidden'" aria-label="Component preview">
          <div class="flex min-h-[49px] shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 max-lg:py-2 sm:px-5">
            <Segmented
              v-model="pane"
              size="xs"
              :options="[
                { label: 'Preview', value: 'preview' },
                { label: 'Reference', value: 'reference' },
              ]"
            />
            <template v-if="pane === 'preview'">
              <Select
                :model-value="previewThemeId"
                size="xs"
                variant="quiet"
                class="min-w-0 flex-1 max-sm:order-last max-sm:w-full max-sm:flex-none"
                :options="(ws?.themes ?? []).map((t) => ({ label: t.name, value: t.id }))"
                aria-label="Theme"
                @update:model-value="(v) => v && (themeId = v)"
              />
              <Select v-model="lang" size="xs" variant="quiet" :options="(me?.reportLanguages ?? ['en']).map((l) => ({ label: languageName(l), value: l }))" aria-label="Language of the report" />
            </template>
          </div>

          <div v-if="pane === 'preview'" class="sk-scroll min-h-0 flex-1 overflow-y-auto bg-sunken">
            <div class="p-3 sm:p-5">
              <div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span class="inline-flex items-center gap-1.5 font-medium text-ink-2"><span class="size-1.5 rounded-full" :class="allErrors.length ? 'bg-attention' : 'bg-success'" />{{ allErrors.length ? "Last valid preview" : "Live preview" }}</span>
                <span>{{ example.engagement.title }} · {{ plural(example.findings.length, "finding") }}</span>
              </div>
              <div v-if="allErrors.length" role="alert" class="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-xs text-ink-2">Fix the template errors to update the preview.</div>
              <div class="sk-scroll overflow-x-auto rounded-xl border border-line bg-white shadow-sm">
                <DocumentRoot :ctx="ctx">
                  <div class="sk-prose" style="padding: clamp(14px, 2vw, 9mm); background: var(--d-bg); overflow-wrap: anywhere">
                    <template v-if="draft.inline">
                      <div style="display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; color: var(--d-primary); font: 600 0.8em var(--d-font-heading); letter-spacing: 0.08em; text-transform: uppercase; border-bottom: 1px solid var(--d-border); padding-bottom: 3mm">
                        <span>{{ example.engagement.code }}</span><span>{{ reportText(lang, "sample.summary") }}</span>
                      </div>
                      <h3 style="margin: 5mm 0 2mm; font-size: 1.5em">{{ example.engagement.title }}</h3>
                      <p v-if="draft.name === 'finding-count'" style="margin: 0">
                        <template v-for="(part, i) in pieces(reportText(lang, 'sample.match', { count: example.findings.length }), ['shown'])" :key="i">
                          <strong v-if="'name' in part" style="color: var(--d-primary)"><ComponentHost :name="draft.name" :props="tryProps" inline :ctx="ctx" /></strong>
                          <template v-else>{{ part.text }}</template>
                        </template>
                      </p>
                      <p v-else style="margin: 0">{{ draft.label }} · <ComponentHost :name="draft.name" :props="tryProps" inline :ctx="ctx" /></p>
                    </template>
                    <ComponentHost v-else :name="draft.name" :props="tryProps" :inline="false" :ctx="ctx" />
                  </div>
                </DocumentRoot>
              </div>
            </div>
            <div v-if="draft.args.length" class="sk-card mx-3 mb-4 p-4 sm:mx-5 sm:p-5">
              <div class="mb-1 flex min-h-7 items-center justify-between gap-2">
                <h3 class="text-sm font-semibold text-ink">Try values</h3>
                <Button size="xs" variant="ghost" :disabled="!Object.keys(tryProps).length" @click="tryProps = {}">Reset to defaults</Button>
              </div>
              <p class="mb-4 text-xs leading-relaxed text-muted">These values only affect the preview. Edit defaults in Properties.</p>
              <ComponentPropsForm :args="draft.args" :props="tryProps" :field-defs="engagementFields" @update="(p) => (tryProps = p)" />
            </div>
          </div>

          <div v-else class="sk-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm [overflow-wrap:anywhere]">
            <h3 class="mb-2 font-semibold text-ink">In scope</h3>
            <dl class="mb-5 flex flex-col gap-2">
              <div v-if="draft.args.length">
                <dt class="font-mono text-xs text-ink">{{ draft.args.map((a) => a.key).join(", ") }}</dt>
                <dd class="text-xs text-muted">This component’s properties, by name.</dd>
              </div>
              <div v-for="s in SCOPE_REFERENCE" :key="s.name">
                <dt class="font-mono text-xs text-ink">{{ s.name }}</dt>
                <dd class="text-xs text-muted">{{ s.description }}</dd>
              </div>
            </dl>
            <h3 class="mb-2 font-semibold text-ink">Template syntax</h3>
            <dl class="mb-5 flex flex-col gap-2">
              <div v-for="d in TEMPLATE_REFERENCE.directives" :key="d.syntax">
                <dt class="font-mono text-xs text-ink">{{ d.syntax }}</dt>
                <dd class="text-xs text-muted">{{ d.description }}</dd>
              </div>
            </dl>
            <h3 class="mb-2 font-semibold text-ink">Helpers</h3>
            <dl class="mb-5 flex flex-col gap-2">
              <div v-for="h in TEMPLATE_REFERENCE.helpers" :key="h.syntax">
                <dt class="font-mono text-xs text-ink">{{ h.syntax }}</dt>
                <dd class="text-xs text-muted">{{ h.description }}</dd>
              </div>
            </dl>
            <h3 class="mb-1 font-semibold text-ink">Methods on values</h3>
            <p class="mb-5 font-mono text-xs leading-relaxed text-ink-2">{{ METHOD_NAMES.join(", ") }}</p>
            <h3 class="mb-1 font-semibold text-ink">Other components as tags</h3>
            <p class="mb-5 font-mono text-xs leading-relaxed text-ink-2">{{ names.filter((n) => n !== draft.name).join(", ") }}</p>
            <h3 class="mb-1 font-semibold text-ink">Not allowed</h3>
            <ul class="mb-2 list-disc pl-4 text-xs text-muted">
              <li v-for="n in TEMPLATE_REFERENCE.notAllowed" :key="n">{{ n }}</li>
            </ul>
            <p class="text-xs text-muted">Templates only display data: they can’t run scripts, load other sites or change the report.</p>
          </div>
        </aside>
      </div>
      <!-- Beside the preview; above everything where there is no room for that. -->
      <DesignAssistant
        v-if="asking && canAsk"
        :url="`/api/components/${id}/generate`"
        :body="() => ({ label: draft.label, ...written() })"
        class="border-line max-lg:order-first max-lg:max-h-[60%] max-lg:border-b lg:w-[340px] lg:border-l lg:[&>header]:h-[49px]"
        placeholder="e.g. A table of open findings by owner, with the oldest due date first"
        files-hint="A screenshot or PDF of something it should look like."
        sends="This component's code, and the files you add, go to the AI provider. Nothing else does."
        @propose="(c) => propose(c as Written)"
        @keep="before = null"
        @discard="discardProposal"
        @close="asking = false"
      />
    </div>

    <Dialog v-model:open="confirmLeave" title="Leave without saving?" size="sm">
      <p class="text-sm text-ink-2">Your changes to {{ draft.label }} haven’t been saved.</p>
      <template #footer>
        <Button variant="ghost" @click="confirmLeave = false">Stay</Button>
        <Button variant="danger" @click="leave">Discard changes</Button>
      </template>
    </Dialog>
  </div>
</template>
