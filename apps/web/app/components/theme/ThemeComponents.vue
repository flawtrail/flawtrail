<script setup lang="ts">
import { COMPONENT_NAME_RE, MAX_THEME_COMPONENTS, OVERRIDABLE_COMPONENTS, THEME_COMPONENT_PREFIX, themeComponents, type ThemeCode, type ThemeTokens } from "@flawtrail/core";
import type { ThemeIssue } from "@flawtrail/renderer";
import { REPLACEMENT_STARTERS } from "@flawtrail/renderer/custom";
import { toast, type MenuEntry } from "@flawtrail/ui";
import { useElementSize } from "@vueuse/core";
import type { NewComponent } from "../library/NewComponentDialog.vue";

// The components of a theme: its own, and the built-in ones that it draws another way.
// A list, the one that is chosen, and beside its code how it looks in the draft.
const props = defineProps<{
  theme: { id: string; name: string; published: boolean };
  files: ThemeFiles;
  issues: ThemeIssue[];
  /** The last code without a mistake, for as long as there is one. */
  working: ThemeCode | null;
  componentNames: string[];
  readonly?: boolean;
}>();
const tokens = defineModel<ThemeTokens>({ required: true });
const chosen = defineModel<string>("chosen", { required: true });
const part = defineModel<ComponentTab>("part", { required: true });
const emit = defineEmits<{ file: [name: string] }>();

const code = computed(() => tokens.value.code);
const all = computed(() => themeEntries({ ...props.theme, components: themeComponents(code.value) }));
const groups = computed(() =>
  [
    { key: "own", title: $t("themes.components.own"), entries: all.value.filter((c) => c.kind !== "override") },
    { key: "replaced", title: $t("themes.components.replaced"), entries: all.value.filter((c) => c.kind === "override") },
  ].filter((g) => g.entries.length),
);
const problems = (name: string) => props.issues.filter((i) => componentOf(i.file)?.name === name).length;

// Where there is room, one of them is always open.
const root = useTemplateRef<HTMLElement>("root");
const { width } = useElementSize(root);
const wide = computed(() => !width.value || width.value >= 768);
const entry = computed(() => all.value.find((c) => c.theme!.component === chosen.value) ?? (wide.value ? (groups.value[0]?.entries[0] ?? null) : null));
const name = computed(() => entry.value?.theme!.component ?? "");
const inPreview = ref(false);
const pane = ref<"preview" | "reference">("preview");
function choose(component: string, tab: ComponentTab = part.value) {
  chosen.value = component;
  part.value = tab;
  inPreview.value = false;
}

// Where the focus goes when what had it is gone.
const back = useTemplateRef<ComponentPublicInstance>("back");
async function focusList(component = name.value) {
  await nextTick();
  // After a dialog has given it back to a button that isn't there any more.
  requestAnimationFrame(() => {
    const at = root.value?.querySelector(`[data-key="${CSS.escape(all.value.find((c) => c.theme!.component === component)?.key ?? "")}"]`);
    (at ?? root.value)?.querySelector("button")?.focus();
  });
}
async function openFromList(component: string) {
  choose(component);
  await nextTick();
  if (!wide.value) (back.value?.$el as HTMLElement | undefined)?.focus();
}
/** One that a dialog has just made. */
async function openNew(component: string) {
  choose(component, "template");
  if (wide.value) return focusList(component);
  await nextTick();
  requestAnimationFrame(() => (back.value?.$el as HTMLElement | undefined)?.focus());
}
function toList() {
  const was = name.value;
  chosen.value = "";
  void focusList(was);
}

// ---- Preview ----
const broken = computed(() => problems(name.value) > 0);
/** As it is typed. One with a mistake in it stays as it was before that. */
const shown = computed(() => ({ ...tokens.value, code: broken.value ? props.working : code.value }));
const canShow = computed(() => !broken.value || !!props.working?.components?.[name.value]);

// ---- Adding ----
const creating = ref(false);
const replacing = ref(false);
const full = computed(() => all.value.length >= MAX_THEME_COMPONENTS);
const taken = computed(() => [...Object.keys(code.value?.components ?? {}), ...Object.keys(code.value?.templates ?? {}).map(withoutWord)]);
const addMenu = computed<MenuEntry[]>(() => [
  { label: $t("library.components.new.button"), description: $t("themes.components.newAbout"), icon: "plus", onSelect: () => (creating.value = true) },
  { label: $t("themes.components.replace"), description: $t("themes.components.replaceAbout"), icon: "replace", onSelect: () => (replacing.value = true) },
]);
function make({ name: n, args, description, inline, ...c }: NewComponent) {
  setComponent(tokens.value, n, { ...c, ...(description && { description }), ...(inline && { inline }), ...(args.length && { args: structuredClone(toRaw(args)) }) });
  void openNew(n);
}
const replaceable = computed(() => OVERRIDABLE_COMPONENTS.filter((n) => !code.value?.components?.[n]));
function replace(n: string) {
  setComponent(tokens.value, n, { ...REPLACEMENT_STARTERS[n]! });
  replacing.value = false;
  void openNew(n);
}

// ---- Another tag, and gone ----
// What a dialog is about stays while it fades out.
const about = ref("");
const label = computed(() => all.value.find((c) => c.theme!.component === about.value)?.label ?? about.value);
const renaming = ref(false);
const newName = ref("");
const nameProblem = computed(() => {
  const n = newName.value.trim();
  if (!n || n === about.value) return "";
  if (!COMPONENT_NAME_RE.test(n)) return $t("themes.components.nameRule");
  if (n.startsWith(THEME_COMPONENT_PREFIX)) return $t("themes.components.namePrefix", { prefix: THEME_COMPONENT_PREFIX });
  if (isBuiltinComponent(n)) return $t("themes.components.isBuiltin");
  return taken.value.includes(n) ? $t("library.components.new.taken") : "";
});
function openRename(n: string) {
  about.value = newName.value = n;
  renaming.value = true;
}
function rename() {
  const n = newName.value.trim();
  if (!n || nameProblem.value) return;
  if (n !== about.value) {
    renameComponent(code.value!, about.value, n);
    chosen.value = n;
  }
  renaming.value = false;
}

const removing = ref(false);
/** Files of the theme that would print something that isn't there any more. */
const leftBehind = computed(() => (code.value && about.value ? printedIn(code.value, about.value).map(fileName) : []));
function openRemove(n: string) {
  about.value = n;
  removing.value = true;
}
function remove() {
  const n = about.value;
  const was = toRaw(code.value!.components![n]!);
  const said = label.value;
  removeComponent(tokens.value, n);
  removing.value = false;
  if (chosen.value === n) chosen.value = "";
  void focusList();
  toast.success($t("themes.removed", { name: said }), {
    ...WAY_BACK,
    description: isBuiltinComponent(n) ? $t("themes.components.builtinAgain") : undefined,
    action: { label: $t("themes.undo"), onClick: () => (setComponent(tokens.value, n, was), choose(n)) },
  });
}

function menu(c: LibraryEntry): MenuEntry[] {
  const n = c.theme!.component;
  const own = c.kind !== "override";
  return [
    { label: $t("library.components.copyTag"), icon: "code", onSelect: () => copyText(`<${c.tag} />`) },
    { label: $t("themes.components.showFile"), icon: "file-code-2", onSelect: () => emit("file", componentFile(n)) },
    ...(props.readonly
      ? []
      : [
          ...(own ? [{ label: $t("themes.components.changeTag"), icon: "pencil-line", onSelect: () => openRename(n) }] : []),
          { separator: true as const },
          { label: $t(own ? "app.common.remove" : "themes.components.useBuiltin"), icon: own ? "trash-2" : "undo-2", danger: own, onSelect: () => openRemove(n) },
        ]),
  ];
}

const editor = ref<{ goTo: (line: number, column?: number) => void } | null>(null);
defineExpose({ goTo: (line: number, column?: number) => editor.value?.goTo(line, column) });
</script>

<template>
  <div ref="root" class="@container/parts flex min-h-0 min-w-0 flex-1">
    <div v-if="!all.length" class="sk-scroll min-h-0 flex-1 overflow-y-auto">
      <EmptyState icon="puzzle" :title="$t('themes.components.none')" :description="$t('themes.components.noneAbout')">
        <template v-if="!readonly">
          <Button variant="primary" icon="plus" @click="creating = true">{{ $t("library.components.new.button") }}</Button>
          <Button variant="secondary" icon="replace" @click="replacing = true">{{ $t("themes.components.replace") }}</Button>
        </template>
      </EmptyState>
    </div>
    <template v-else>
      <section :class="['flex min-h-0 w-full shrink-0 flex-col border-line bg-panel @min-[768px]/parts:w-72 @min-[768px]/parts:border-r', entry && '@max-[768px]/parts:hidden']" :aria-label="$t('library.components.title')">
        <div class="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line pr-2 pl-5">
          <h2 class="text-sm font-semibold text-ink">{{ $t("library.components.title") }}</h2>
          <Menu v-if="!readonly" :items="addMenu" placement="bottom-end" width="w-72">
            <Button size="xs" variant="ghost" icon="plus" class="max-md:h-9" :disabled="full" :title="full ? $t('themes.components.full', { count: MAX_THEME_COMPONENTS }) : undefined">{{ $t("app.common.add") }}</Button>
          </Menu>
        </div>
        <div class="sk-scroll min-h-0 flex-1 overflow-y-auto p-2">
          <section v-for="g in groups" :key="g.key" class="mb-3">
            <h3 class="flex h-8 items-center px-3 text-xs font-medium text-muted">{{ g.title }}</h3>
            <ComponentRows compact :entries="g.entries" :chosen="entry?.key ?? null" :menu="menu" :problems="(c) => problems(c.theme!.component)" @choose="(c) => openFromList(c.theme!.component)" />
          </section>
        </div>
      </section>

      <div v-if="entry" class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div class="flex min-h-10 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 @min-[768px]/parts:px-4">
          <Button ref="back" size="sm" variant="ghost" square icon="chevron-left" class="max-md:size-10 @min-[768px]/parts:hidden" :aria-label="$t('themes.components.back')" @click="toList" />
          <h2 class="min-w-0 truncate text-sm font-semibold text-ink" :title="entry.label">{{ entry.label }}</h2>
          <code class="mr-auto truncate font-mono text-xs text-muted max-sm:hidden">{{ entry.tag }}</code>
          <Button size="sm" variant="ghost" :icon="inPreview ? 'pencil-line' : 'eye'" class="max-sm:ml-auto max-md:h-10 @min-[1060px]/parts:hidden" @click="inPreview = !inPreview">{{ $t(inPreview ? "app.common.edit" : "library.components.preview") }}</Button>
          <Menu :items="menu(entry)" placement="bottom-end">
            <Button size="sm" variant="ghost" square icon="ellipsis" class="max-md:size-10" :aria-label="$t('library.components.more', { name: entry.label })" />
          </Menu>
        </div>
        <div class="flex min-h-0 flex-1">
          <ThemeComponentEditor
            ref="editor"
            :key="name"
            v-model="tokens.code!"
            v-model:part="part"
            :name="name"
            :files="files"
            :issues="issues"
            :component-names="componentNames"
            :readonly="readonly"
            :class="['min-w-0 bg-panel', inPreview && '@max-[1060px]/parts:hidden']"
            @rename="openRename(name)"
            @file="(f) => emit('file', f)"
          />
          <aside :class="['flex min-h-0 min-w-0 flex-1 flex-col border-line @min-[1060px]/parts:w-[46%] @min-[1060px]/parts:flex-none @min-[1060px]/parts:border-l', !inPreview && '@max-[1060px]/parts:hidden']" :aria-label="$t('library.components.preview')">
            <div class="flex h-[37px] shrink-0 items-center gap-2 border-b border-line bg-panel px-4">
              <Segmented v-model="pane" size="xs" :aria-label="$t('themes.beside')" :options="[{ label: $t('library.components.preview'), value: 'preview' }, { label: $t('themes.reference.title'), value: 'reference' }]" />
            </div>
            <div class="sk-scroll min-h-0 flex-1 overflow-y-auto">
              <ThemeCodeReference v-if="pane === 'reference'" :file="componentFile(name, part === 'word' ? 'docx.vue' : 'vue')" :code="tokens.code!" class="bg-panel" />
              <div v-else class="p-4">
                <p v-if="broken" role="status" class="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-xs text-ink-2">{{ $t(canShow ? "themes.components.lastWorking" : "themes.components.fixFirst") }}</p>
                <ClientOnly><ComponentPreview v-if="canShow" :entry="entry" :tokens="shown" :themes="[]" theme="" bare /></ClientOnly>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </template>

    <LazyNewComponentDialog v-model:open="creating" :taken="taken" :make="make" />
    <ThemeReplaceDialog v-model:open="replacing" :names="replaceable" @choose="replace" />

    <Dialog v-model:open="renaming" :title="$t('themes.components.changeTagOf', { name: label })" size="sm">
      <form class="flex flex-col gap-4" @submit.prevent="rename">
        <TextField v-model="newName" :label="$t('library.components.tag')" size="sm" input-class="font-mono text-xs" :error="nameProblem || undefined" :help="$t('themes.components.changeTagAbout', { tag: `{{${THEME_COMPONENT_PREFIX}${newName.trim() || about}}}` })" autofocus />
        <ThemeComponentUse v-if="about" :theme="theme.id" :name="about" />
      </form>
      <template #footer>
        <Button variant="ghost" @click="renaming = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="primary" :disabled="!newName.trim() || !!nameProblem" @click="rename">{{ $t("app.common.save") }}</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="removing" :title="$t(isBuiltinComponent(about) ? 'themes.components.useBuiltinTitle' : 'themes.components.removeTitle', { name: label })" size="sm">
      <p v-if="isBuiltinComponent(about)" class="text-sm text-ink-2">{{ $t("themes.components.useBuiltinAbout") }}</p>
      <div v-else class="flex flex-col gap-3">
        <p class="text-sm text-ink-2">{{ $t("themes.components.removeAbout") }}</p>
        <Notice v-if="leftBehind.length">{{ $t("themes.components.printedIn", { files: formatList(leftBehind) }) }}</Notice>
        <ThemeComponentUse v-if="about" :theme="theme.id" :name="about" />
      </div>
      <template #footer>
        <Button variant="ghost" @click="removing = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="danger" @click="remove">{{ $t(isBuiltinComponent(about) ? "themes.components.useBuiltin" : "app.common.remove") }}</Button>
      </template>
    </Dialog>
  </div>
</template>
