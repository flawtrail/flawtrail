<script setup lang="ts">
import { THEME_COMPONENT_PREFIX, linesBeforeCss, themeComponents, type ThemeCode } from "@flawtrail/core";
import type { ThemeIssue } from "@flawtrail/renderer";
import { toast } from "@flawtrail/ui";

// One component of a theme: its template, its CSS, the template it has for Word, and for
// one of the theme's own what it is called and can be set to. That is kept as the text of
// its JSON file, so that one with a mistake in it is the same here and among the files.
const props = defineProps<{ name: string; files: ThemeFiles; issues: ThemeIssue[]; componentNames: string[]; readonly?: boolean }>();
const code = defineModel<ThemeCode>({ required: true });
const part = defineModel<ComponentTab>("part", { required: true });
const emit = defineEmits<{ rename: []; file: [name: string] }>();

const { data: ws } = useWorkspace();
const engagementFields = computed(() => (ws.value?.fields ?? []).filter((f) => f.entity === "engagement"));

const component = computed(() => code.value.components![props.name]!);
const info = computed(() => themeComponents(code.value).find((c) => c.name === props.name)!);
const paths = computed(() => ({ vue: componentFile(props.name), docx: componentFile(props.name, "docx.vue"), json: componentFile(props.name, "json") }));

// ---- What is wrong ----
const before = computed(() => linesBeforeCss(component.value.template));
const inFile = (file: string) => props.issues.filter((i) => i.file === file);
const errors = computed<Record<ComponentTab, ThemeIssue[]>>(() => ({
  template: inFile(paths.value.vue).filter((i) => i.line <= before.value),
  css: inFile(paths.value.vue).filter((i) => i.line > before.value).map((i) => ({ ...i, line: i.line - before.value })),
  word: inFile(paths.value.docx),
  // Each form on its own, so that it says what is wrong with it.
  about: about.value ? wrong({ ...about.value, args: undefined }) : inFile(paths.value.json),
  properties: about.value ? wrong({ args: about.value.args }) : [],
}));
const wrong = (part: ComponentAbout): ThemeIssue[] => jsonErrors(paths.value.json, aboutText(part)).map((e) => ({ file: paths.value.json, ...e }));

const tabs = computed(() => [
  { label: $t("themes.components.template"), value: "template" as const, count: errors.value.template.length },
  { label: "CSS", value: "css" as const, count: errors.value.css.length },
  { label: "Word", value: "word" as const, count: errors.value.word.length },
  ...(info.value.overrides
    ? []
    : [
        { label: $t("library.components.properties"), value: "properties" as const, count: errors.value.properties.length },
        { label: $t("library.components.details"), value: "about" as const, count: errors.value.about.length },
      ]),
]);
// A built-in one has fewer.
const tab = computed({ get: () => (tabs.value.some((t) => t.value === part.value) ? part.value : "template"), set: (v) => (part.value = v) });

// ---- Code ----
const source = computed({
  get: () => (tab.value === "css" ? component.value.css : tab.value === "word" ? (component.value.docx ?? "") : component.value.template),
  set: (v) => {
    if (tab.value === "css") component.value.css = v;
    else if (tab.value === "word") component.value.docx = v;
    else component.value.template = v;
  },
});
const isCode = computed(() => tab.value === "template" || tab.value === "css" || (tab.value === "word" && component.value.docx !== undefined));
const suggestions = computed(() => (tab.value === "css" ? cssVariableSuggestions : templateSuggestions(code.value, props.componentNames, props.name)));
const editor = ref<{ goTo: (line: number, column?: number) => void } | null>(null);
function removeWord() {
  const { docx } = component.value;
  delete component.value.docx;
  const c = component.value;
  toast.success($t("themes.components.wordRemoved"), { ...WAY_BACK, action: { label: $t("themes.undo"), onClick: () => (c.docx = docx) } });
}
defineExpose({ goTo: (line: number, column?: number) => editor.value?.goTo(line, column) });

// ---- What it is called and can be set to ----
const about = computed(() => readAbout(props.files.read(paths.value.json)));
const set = (change: Partial<ComponentAbout>) => props.files.write(paths.value.json, aboutText({ ...about.value, ...change }));
const args = computed({ get: () => about.value?.args ?? [], set: (v) => set({ args: v.length ? v : undefined }) });
const icon = computed({ get: () => about.value?.icon ?? info.value.icon, set: (v) => set({ icon: v }) });
const placement = computed({ get: () => (about.value?.inline ? "inline" : "block"), set: (v) => set({ inline: v === "inline" || undefined }) });
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <Tabs v-model="tab" class="shrink-0" list-class="px-4" :aria-label="info.label" :tabs="tabs" />

    <template v-if="isCode">
      <CodeEditor
        :key="`${name}/${tab}`"
        ref="editor"
        v-model="source"
        :language="tab === 'css' ? 'css' : 'vue'"
        :errors="errors[tab]"
        :completions="suggestions"
        :readonly="readonly"
        :aria-label="tab === 'css' ? 'CSS' : $t(tab === 'word' ? 'themes.components.wordTemplate' : 'themes.components.template')"
        min-height="0"
        class="min-h-0 flex-1 overflow-hidden !rounded-none !border-0"
      />
      <ul v-if="errors[tab].length" class="sk-scroll max-h-40 shrink-0 overflow-y-auto border-t border-line p-2" :aria-label="$t('themes.problemList')">
        <li v-for="(e, i) in errors[tab]" :key="i">
          <button type="button" class="flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-hover" @click="editor?.goTo(e.line, e.column)">
            <Icon name="circle-alert" :size="14" class="mt-0.5 shrink-0 text-danger" />
            <span class="min-w-0 text-ink-2 [overflow-wrap:anywhere]"><span class="font-mono text-xs text-muted">{{ $t("themes.line", { line: e.line }) }}</span> {{ e.message }}</span>
          </button>
        </li>
      </ul>
      <div v-if="tab !== 'template'" class="flex shrink-0 flex-wrap items-center gap-2 border-t border-line px-4 py-2">
        <p class="min-w-0 flex-1 text-xs leading-relaxed text-muted">{{ $t(tab === "css" ? "themes.components.cssAbout" : "themes.components.wordAbout") }}</p>
        <Button v-if="tab === 'word' && !readonly" size="xs" variant="ghost" @click="removeWord">{{ $t("app.common.remove") }}</Button>
      </div>
    </template>

    <EmptyState v-else-if="tab === 'word'" icon="file-text" :title="$t('themes.components.noWord')" :description="$t('themes.components.noWordAbout')">
      <Button v-if="!readonly" size="sm" variant="secondary" icon="plus" @click="component.docx = component.template">{{ $t("themes.components.addWord") }}</Button>
    </EmptyState>

    <EmptyState v-else-if="!about" icon="file-json" :title="$t('themes.components.brokenJson', { file: paths.json })" :description="$t('themes.components.brokenJsonAbout')">
      <Button size="sm" variant="secondary" @click="emit('file', paths.json)">{{ $t("themes.openFile") }}</Button>
    </EmptyState>

    <div v-else :inert="readonly" class="sk-scroll min-h-0 flex-1 overflow-y-auto p-4">
      <div v-if="tab === 'properties'" class="max-w-3xl">
        <p class="mb-4 text-sm text-muted">{{ $t("themes.components.propertiesAbout") }}</p>
        <ArgsEditor :key="name" v-model="args" :field-defs="engagementFields" />
      </div>
      <div v-else class="flex max-w-xl flex-col gap-4">
        <TextField :model-value="about.label ?? ''" :label="$t('app.common.name')" size="sm" :maxlength="80" :placeholder="info.label" @update:model-value="(v) => set({ label: String(v ?? '') || undefined })" />
        <TextArea :model-value="about.description ?? ''" :label="$t('themes.components.description')" :rows="2" :placeholder="$t('themes.components.descriptionExample')" @update:model-value="(v) => set({ description: String(v ?? '') || undefined })" />
        <Field :label="$t('library.components.tag')" :help="$t('themes.components.tagAbout')">
          <div class="flex min-h-8 flex-wrap items-center gap-2">
            <code class="min-w-0 rounded bg-sunken px-1.5 py-0.5 font-mono text-xs text-ink-2 [overflow-wrap:anywhere]">{{ THEME_COMPONENT_PREFIX }}{{ name }}</code>
            <Button v-if="!readonly" size="xs" variant="ghost" @click="emit('rename')">{{ $t("themes.components.changeTag") }}</Button>
          </div>
        </Field>
        <Field :label="$t('library.components.placement')">
          <Segmented v-model="placement" size="xs" :options="[{ label: $t('library.components.placedBlock'), value: 'block' }, { label: $t('library.components.placedInline'), value: 'inline' }]" />
        </Field>
        <ComponentIconField v-model="icon" />
      </div>
      <ul v-if="errors[tab].length" class="mt-4 flex flex-col gap-1">
        <li v-for="(e, i) in errors[tab]" :key="i" class="flex items-start gap-2 text-sm text-ink-2"><Icon name="circle-alert" :size="14" class="mt-0.5 shrink-0 text-danger" />{{ e.message }}</li>
      </ul>
    </div>
  </div>
</template>
