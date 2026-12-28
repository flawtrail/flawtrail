<script setup lang="ts">
import { toast } from "@flawtrail/ui";
import { THEME_ENTRY_TEMPLATES, THEME_SECTIONS, THEME_SETTING_TYPES, THEME_TEMPLATE_NAME_RE, THEME_TOKEN_FIELDS, ownFields, type ThemeCode, type ThemeTokens } from "@flawtrail/core";
import { THEME_HELPERS, type ThemeIssue } from "@flawtrail/renderer";
import { HELPER_NAMES, METHOD_NAMES, SCOPE_REFERENCE } from "@flawtrail/renderer/custom";

// The files of a theme written as code: its templates, styles.css and
// settings.json. Edits go straight to the draft. settings.json is taken over
// once it's valid; until then only `settingsSource` has it.
const props = defineProps<{ issues: ThemeIssue[]; componentNames: string[]; readonly?: boolean }>();
const t = defineModel<ThemeTokens>({ required: true });
const file = defineModel<string>("file", { required: true });
const settingsSource = defineModel<string>("settingsSource", { required: true });

const code = computed(() => t.value.code as ThemeCode);
const STYLES = "styles.css";
const SETTINGS = "settings.json";
const templates = computed(() => templateOrder(code.value));
const files = computed(() => [...templates.value, STYLES, SETTINGS]);
const current = computed(() => (files.value.includes(file.value) ? file.value : (files.value[0] ?? STYLES)));
const isTemplate = computed(() => current.value !== STYLES && current.value !== SETTINGS);
const isEntry = (n: string) => (THEME_ENTRY_TEMPLATES as readonly string[]).includes(n);
const fileLabel = (n: string) => (n === STYLES || n === SETTINGS ? n : `${n}.vue`);

// ---- settings.json ----
const settingsErrors = computed(() => {
  const r = parseSettingsText(settingsSource.value);
  return r.ok ? [] : r.errors;
});
function editSettings(text: string) {
  settingsSource.value = text;
  const r = parseSettingsText(text);
  if (r.ok) code.value.settings = r.settings;
}

const source = computed({
  get: () => (current.value === STYLES ? code.value.styles : current.value === SETTINGS ? settingsSource.value : (code.value.templates[current.value] ?? "")),
  set: (v: string) => {
    if (current.value === STYLES) code.value.styles = v;
    else if (current.value === SETTINGS) editSettings(v);
    else code.value.templates[current.value] = v;
  },
});
const allIssues = computed<ThemeIssue[]>(() => [...settingsErrors.value.map((e) => ({ file: SETTINGS, line: e.line, column: e.column, message: e.message })), ...props.issues]);
const errors = computed(() => allIssues.value.filter((i) => i.file === current.value));
const count = (n: string) => allIssues.value.filter((i) => i.file === n).length;

// ---- Suggestions ----
const templateCompletions = computed(() => [
  ...ownFields(code.value).map((f) => ({ label: `s.${f.key}`, type: "variable", detail: f.type, info: f.label })),
  ...Object.entries(THEME_TOKEN_FIELDS).map(([k, f]) => ({ label: `tokens.${k}`, type: "variable", info: f.label })),
  ...["cover", "toc", "sections", "findings", "finding", "page", "watermark"].map((label) => ({ label, type: "variable" })),
  ...SCOPE_REFERENCE.map((s) => ({ label: s.name.split(" ")[0]!, type: "variable", info: s.description })),
  ...THEME_HELPERS.map((x) => ({ label: x.name, type: "function", info: x.description })),
  ...HELPER_NAMES.map((label) => ({ label, type: "function" })),
  ...METHOD_NAMES.map((label) => ({ label, type: "method" })),
  ...["report-page", "report-flow", "report-body", "report-rich", "report-code"].map((label) => ({ label, type: "type", detail: "engine" })),
  ...templates.value.filter((n) => !isEntry(n)).map((n) => ({ label: `theme-${n}`, type: "type", detail: "template" })),
  ...props.componentNames.map((label) => ({ label, type: "type", detail: "component" })),
]);
const cssCompletions = computed(() => [
  ...ownFields(code.value).map((f) => ({ label: `{{ s.${f.key} }}`, type: "variable", detail: f.type, info: f.label })),
  ...["primary", "secondary", "accent", "text", "heading", "muted", "border", "surface", "bg", "link", "radius", "font-body", "font-heading", "font-mono", "size", "sev-critical", "sev-high", "sev-medium", "sev-low", "sev-info"].map((v) => ({ label: `var(--d-${v})`, type: "constant" })),
]);
const settingsCompletions = [
  ...Object.entries(THEME_TOKEN_FIELDS).map(([label, f]) => ({ label, type: "constant", info: f.label })),
  ...THEME_SECTIONS.map((label) => ({ label, type: "type", detail: "built-in section" })),
  ...THEME_SETTING_TYPES.map((label) => ({ label, type: "keyword", detail: "field type" })),
  ...["section", "title", "icon", "description", "fields", "token", "key", "label", "type", "help", "default", "options", "min", "max", "step", "unit", "builtin"].map((label) => ({ label, type: "property" })),
];
const completions = computed(() => (isTemplate.value ? templateCompletions.value : current.value === STYLES ? cssCompletions.value : settingsCompletions));

const editor = ref<{ insert: (text: string) => void; goTo: (line: number, column?: number) => void } | null>(null);
async function show(i: ThemeIssue) {
  file.value = i.file;
  await nextTick();
  editor.value?.goTo(i.line, i.column);
}

// ---- Adding, renaming and removing templates ----
const naming = ref<"add" | "rename" | null>(null);
const newName = ref("");
const nameProblem = computed(() => {
  const n = newName.value.trim();
  if (!n) return "";
  if (!THEME_TEMPLATE_NAME_RE.test(n)) return "Use lower-case letters, digits and dashes, starting with a letter.";
  if (isEntry(n)) return `"${n}" is a page template. Add it from the menu.`;
  if (n !== (naming.value === "rename" ? current.value : "") && templates.value.includes(n)) return "There's already a template with that name.";
  return "";
});
const addMenu = computed(() => {
  const missing = THEME_ENTRY_TEMPLATES.filter((n) => !templates.value.includes(n));
  return [
    ...missing.map((n) => ({
      label: fileLabel(n),
      description: ENTRY_NOTES[n],
      icon: "file-code-2",
      onSelect: () => {
        if (n === "background") code.value.templates[n] = "<!-- Drawn behind every page. page.kind is cover, toc, body or page. -->\n";
        else addStandardTemplate(code.value, n);
        file.value = n;
      },
    })),
    ...(missing.length ? [{ separator: true as const }] : []),
    { label: "Partial…", description: "A piece the other templates can use", icon: "puzzle", onSelect: () => openName("add") },
  ];
});
const ENTRY_NOTES: Record<string, string> = {
  document: "Which pages there are, in order",
  header: "Top of every page except covers",
  footer: "Bottom of every page except covers",
  background: "Behind every page",
  finding: "How one finding is printed",
};
function openName(mode: "add" | "rename") {
  newName.value = mode === "rename" ? current.value : "";
  naming.value = mode;
}
function saveName() {
  const n = newName.value.trim();
  if (!n || nameProblem.value) return;
  if (naming.value === "add") code.value.templates[n] = `<!-- Print it with <theme-${n} />. Attributes arrive as props. -->\n`;
  else if (n !== current.value) renameTemplate(code.value, current.value, n);
  naming.value = null;
  file.value = n;
}
function remove() {
  const name = current.value;
  const source = code.value.templates[name]!;
  delete code.value.templates[name];
  file.value = files.value[0]!;
  toast.success(`Removed ${fileLabel(name)}`, {
    description: isEntry(name) ? "The built-in template is used instead." : undefined,
    action: { label: "Undo", onClick: () => ((code.value.templates[name] = source), (file.value = name)) },
  });
}
</script>

<template>
  <div class="flex min-h-0 min-w-0 flex-1">
    <nav class="sk-scroll hidden w-48 shrink-0 flex-col overflow-y-auto border-r border-line p-2 lg:flex" aria-label="Theme files">
      <div class="flex h-8 items-center justify-between pl-2">
        <h2 class="text-xs font-medium text-muted">Templates</h2>
        <Menu v-if="!readonly" :items="addMenu" placement="bottom-start" width="w-72">
          <Button size="xs" variant="ghost" square icon="plus" aria-label="Add a template" />
        </Menu>
      </div>
      <template v-for="n in files" :key="n">
        <h2 v-if="n === STYLES" class="mt-3 flex h-8 items-center pl-2 text-xs font-medium text-muted">Look and settings</h2>
        <button
          type="button"
          :aria-current="current === n ? 'true' : undefined"
          :class="['flex h-8 w-full shrink-0 items-center gap-2 rounded-sm px-2 text-left text-sm transition-colors', current === n ? 'bg-active font-medium text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink']"
          @click="file = n"
        >
          <span class="min-w-0 flex-1 truncate">{{ fileLabel(n) }}</span>
          <span v-if="count(n)" class="shrink-0 text-xs text-danger tabular-nums" :aria-label="plural(count(n), 'problem')">{{ count(n) }}</span>
        </button>
      </template>
    </nav>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <div class="flex min-h-10 shrink-0 items-center gap-1 border-b border-line px-3 lg:px-4">
        <Select v-model="file" :options="files.map((n) => ({ label: fileLabel(n), value: n }))" size="sm" class="min-w-0 flex-1 py-1 lg:hidden" aria-label="File" />
        <h2 class="mr-auto truncate font-mono text-xs text-ink-2 max-lg:hidden">{{ fileLabel(current) }}</h2>
        <Menu v-if="!readonly" :items="addMenu" placement="bottom-end" width="w-72">
          <Button size="sm" variant="ghost" square icon="plus" aria-label="Add a template" class="lg:hidden" />
        </Menu>
        <template v-if="isTemplate && !readonly">
          <Button v-if="!isEntry(current)" size="xs" variant="ghost" @click="openName('rename')">Rename</Button>
          <Button size="xs" variant="ghost" @click="remove">Remove</Button>
        </template>
      </div>
      <CodeEditor
        :key="current"
        ref="editor"
        v-model="source"
        :language="isTemplate ? 'vue' : current === STYLES ? 'css' : 'text'"
        :errors="errors"
        :completions="completions"
        :readonly="readonly"
        :aria-label="fileLabel(current)"
        min-height="0"
        class="min-h-0 flex-1 overflow-hidden !rounded-none !border-0"
      />
      <ul v-if="allIssues.length" class="sk-scroll max-h-40 shrink-0 overflow-y-auto border-t border-line p-2" aria-label="Problems">
        <li v-for="(i, n) in allIssues" :key="n">
          <button type="button" class="flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-hover" @click="show(i)">
            <Icon name="circle-alert" :size="14" class="mt-0.5 shrink-0 text-danger" />
            <span class="min-w-0 text-ink-2 [overflow-wrap:anywhere]"><span class="font-mono text-xs text-muted">{{ fileLabel(i.file) }}:{{ i.line }}</span> {{ i.message }}</span>
          </button>
        </li>
      </ul>
    </div>

    <Dialog :open="naming !== null" :title="naming === 'rename' ? 'Rename template' : 'New partial'" size="sm" @update:open="(o) => !o && (naming = null)">
      <form @submit.prevent="saveName">
        <TextField v-model="newName" label="Name" size="sm" input-class="font-mono text-xs" placeholder="contact-details" :error="nameProblem || undefined" :help="naming === 'rename' ? 'Tags that print it are renamed too.' : 'Other templates print it as a tag, such as <theme-contact-details />.'" autofocus />
      </form>
      <template #footer>
        <Button variant="ghost" @click="naming = null">Cancel</Button>
        <Button variant="primary" :disabled="!newName.trim() || !!nameProblem" @click="saveName">{{ naming === "rename" ? "Rename" : "Add partial" }}</Button>
      </template>
    </Dialog>
  </div>
</template>
