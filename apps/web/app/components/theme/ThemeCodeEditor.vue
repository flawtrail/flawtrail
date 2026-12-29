<script setup lang="ts">
import { toast, type MenuEntry } from "@flawtrail/ui";
import { THEME_ENTRY_TEMPLATES, THEME_TEMPLATE_NAME_RE, type ThemeCode, type ThemeTokens } from "@flawtrail/core";
import type { ThemeIssue } from "@flawtrail/renderer";

// The files of a theme written as code, as its folder has them: templates, the ones
// that stand in for them in Word, components, styles.css and settings.json.
const props = defineProps<{ files: ThemeFiles; issues: ThemeIssue[]; componentNames: string[]; readonly?: boolean }>();
const t = defineModel<ThemeTokens>({ required: true });
const file = defineModel<string>("file", { required: true });

const code = computed(() => t.value.code as ThemeCode);
const groups = computed(() =>
  [
    { key: "templates", title: $t("themes.files.templates"), files: templateOrder(code.value) },
    { key: "components", title: $t("library.components.title"), files: componentFiles(code.value) },
    { key: "look", title: $t("themes.files.look"), files: [STYLES_FILE, SETTINGS_FILE] },
  ].filter((g) => g.files.length || g.key === "templates"),
);
const names = computed(() => groups.value.flatMap((g) => g.files));
const current = computed(() => (names.value.includes(file.value) ? file.value : names.value[0]!));
const component = computed(() => componentOf(current.value));
const isTemplate = computed(() => !component.value && current.value !== STYLES_FILE && current.value !== SETTINGS_FILE);
const templates = computed(() => templateOrder(code.value));
/** Under the title of their group, so without the folder. */
const short = (n: string) => fileName(n).split("/").at(-1)!;

const source = computed({ get: () => props.files.read(current.value), set: (v) => props.files.write(current.value, v) });
const errors = computed(() => props.issues.filter((i) => i.file === current.value));
const count = (n: string) => props.issues.filter((i) => i.file === n).length;
const language = computed(() => (current.value === STYLES_FILE ? "css" : current.value.endsWith(".json") ? "text" : "vue"));
const suggestions = computed(() => {
  if (current.value === STYLES_FILE) return stylesSuggestions(code.value);
  if (current.value === SETTINGS_FILE) return settingsSuggestions();
  return component.value?.part === "json" ? aboutSuggestions() : templateSuggestions(code.value, props.componentNames, component.value?.name);
});

const editor = ref<{ goTo: (line: number, column?: number) => void } | null>(null);
defineExpose({ goTo: (line: number, column?: number) => editor.value?.goTo(line, column) });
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
  if (!THEME_TEMPLATE_NAME_RE.test(n) || n.endsWith(".docx")) return "Use lower-case letters, digits and dashes, starting with a letter.";
  if (isPageTemplate(n)) return `"${n}" is a page template. Add it from the menu.`;
  if (n === (naming.value === "rename" ? current.value : "")) return "";
  if (templates.value.includes(n)) return "There's already a template with that name.";
  // Both would be written <theme-NAME>.
  return code.value.components?.[n] && !isBuiltinComponent(n) ? $t("themes.files.isComponent") : "";
});
/** The file for Word that the open one doesn't have yet. What is behind the pages isn't in a Word file. */
const forWord = computed(() => {
  if (component.value) return component.value.part === "vue" && code.value.components![component.value.name]!.docx === undefined ? componentFile(component.value.name, "docx.vue") : null;
  return isTemplate.value && withoutWord(current.value) === current.value && current.value !== "background" && !templates.value.includes(`${current.value}.docx`) ? `${current.value}.docx` : null;
});
function addForWord() {
  const at = component.value;
  const added = forWord.value!;
  if (at) code.value.components![at.name]!.docx = code.value.components![at.name]!.template;
  else code.value.templates[added] = code.value.templates[current.value]!;
  file.value = added;
}
const addMenu = computed<MenuEntry[]>(() => {
  const missing = THEME_ENTRY_TEMPLATES.filter((n) => !templates.value.includes(n));
  return [
    ...missing.map((n) => ({
      label: short(n),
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
    ...(forWord.value ? [{ label: short(forWord.value), description: $t("themes.files.forWord"), icon: "file-text", onSelect: addForWord }] : []),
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
const mayRemove = computed(() => isTemplate.value || component.value?.part === "docx.vue");
function remove() {
  const name = current.value;
  const { templates: all, components } = code.value;
  const at = component.value;
  const was = props.files.read(name);
  if (at) delete components![at.name]!.docx;
  else delete all[name];
  file.value = at ? componentFile(at.name) : withoutWord(name) !== name ? withoutWord(name) : names.value[0]!;
  toast.success(`Removed ${fileName(name)}`, {
    ...WAY_BACK,
    description: at || withoutWord(name) !== name ? $t("themes.files.wordUses", { file: short(file.value) }) : isPageTemplate(name) ? "The built-in template is used instead." : undefined,
    action: { label: $t("themes.undo"), onClick: () => (at ? (components![at.name]!.docx = was) : (all[name] = was), (file.value = name)) },
  });
}
</script>

<template>
  <div class="flex min-h-0 min-w-0 flex-1">
    <nav class="sk-scroll hidden w-56 shrink-0 flex-col overflow-y-auto border-r border-line p-2 lg:flex" aria-label="Theme files">
      <section v-for="g in groups" :key="g.key" class="mb-3" :aria-label="g.title">
        <div class="flex h-8 items-center justify-between pl-2">
          <h2 class="text-xs font-medium text-muted">{{ g.title }}</h2>
          <Menu v-if="g.key === 'templates' && !readonly" :items="addMenu" placement="bottom-start" width="w-72">
            <Button size="xs" variant="ghost" square icon="plus" aria-label="Add a template" />
          </Menu>
        </div>
        <button
          v-for="n in g.files"
          :key="n"
          type="button"
          :aria-current="current === n ? 'true' : undefined"
          :title="fileName(n)"
          :class="['flex h-8 w-full shrink-0 items-center gap-2 rounded-sm px-2 text-left text-sm transition-colors', current === n ? 'bg-active font-medium text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink']"
          @click="file = n"
        >
          <span class="min-w-0 flex-1 truncate">{{ short(n) }}</span>
          <span v-if="count(n)" class="shrink-0 text-xs text-danger tabular-nums" :aria-label="$t('themes.problems', { count: count(n) })">{{ count(n) }}</span>
        </button>
        <p v-if="!g.files.length" class="px-2 text-xs leading-relaxed text-muted">{{ $t("themes.files.builtinLayout") }}</p>
      </section>
    </nav>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <div class="flex min-h-10 shrink-0 items-center gap-1 border-b border-line px-3 lg:px-4">
        <Select v-model="file" :options="names.map((n) => ({ label: fileName(n), value: n }))" size="sm" class="min-w-0 flex-1 py-1 lg:hidden" aria-label="File" />
        <h2 class="mr-auto truncate font-mono text-xs text-ink-2 max-lg:hidden">{{ fileName(current) }}</h2>
        <Menu v-if="!readonly" :items="addMenu" placement="bottom-end" width="w-72">
          <Button size="sm" variant="ghost" square icon="plus" aria-label="Add a template" class="lg:hidden" />
        </Menu>
        <template v-if="!readonly">
          <Button v-if="isTemplate && !isPageTemplate(current) && withoutWord(current) === current" size="xs" variant="ghost" class="max-md:h-9" @click="openName('rename')">Rename</Button>
          <Button v-if="mayRemove" size="xs" variant="ghost" class="max-md:h-9" @click="remove">Remove</Button>
        </template>
      </div>
      <CodeEditor
        :key="current"
        ref="editor"
        v-model="source"
        :language="language"
        :errors="errors"
        :completions="suggestions"
        :readonly="readonly"
        :aria-label="fileName(current)"
        min-height="0"
        class="min-h-0 flex-1 overflow-hidden !rounded-none !border-0"
      />
      <ul v-if="issues.length" class="sk-scroll max-h-40 shrink-0 overflow-y-auto border-t border-line p-2" aria-label="Problems">
        <li v-for="(i, n) in issues" :key="n">
          <button type="button" class="flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-hover" @click="show(i)">
            <Icon name="circle-alert" :size="14" class="mt-0.5 shrink-0 text-danger" />
            <span class="min-w-0 text-ink-2 [overflow-wrap:anywhere]"><span class="font-mono text-xs text-muted">{{ fileName(i.file) }}:{{ i.line }}</span> {{ i.message }}</span>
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
