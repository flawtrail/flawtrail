<script setup lang="ts">
import { BUILTIN_COMPONENT_NAMES, COMPONENT_NAME_RE, THEME_COMPONENT_PREFIX, type CustomComponentInput } from "@flawtrail/core";
import { STARTER_EXAMPLES } from "@flawtrail/renderer/custom";

// A new component for the organisation: blank, from an example or described to the assistant.
// With `make` it is one for a theme, and what becomes of it is up to whoever asked for it.
export type NewComponent = Pick<CustomComponentInput, "name" | "label" | "description" | "inline" | "args" | "template" | "css"> & { icon?: string };
const props = defineProps<{ taken: string[]; make?: (c: NewComponent) => void }>();
const open = defineModel<boolean>("open", { required: true });
const { me, can } = useMe();
const { load } = useWorkspace();

const canDescribe = computed(() => !props.make && can("ai.use") && !!me.value?.ai?.enabled);
const starts = computed(() => [
  ...(canDescribe.value ? [{ id: "describe", label: $t("library.components.new.describe"), icon: "sparkles", description: $t("library.components.new.describeAbout") }] : []),
  { id: "blank", label: $t("library.components.new.blank"), icon: "file-text", description: $t("library.components.new.blankAbout") },
  ...STARTER_EXAMPLES,
]);
const form = reactive({ label: "", start: "blank" });
let suggested = "";
watch(open, (is) => {
  if (!is) return;
  Object.assign(form, { label: "", start: "blank" });
  suggested = "";
});

const isTaken = (tag: string) => (BUILTIN_COMPONENT_NAMES as readonly string[]).includes(tag) || props.taken.includes(tag);
/** A theme has its components without the start of the tag that they all have. */
const own = (tag: string) => (props.make && tag.startsWith(THEME_COMPONENT_PREFIX) ? tag.slice(THEME_COMPONENT_PREFIX.length) : tag);
const name = computed(() => own(componentTag(form.label)));
const tag = computed(() => (props.make ? THEME_COMPONENT_PREFIX : "") + name.value);
const problem = computed(() => {
  const label = form.label.trim();
  if (!label) return null;
  if (!COMPONENT_NAME_RE.test(name.value)) return $t("library.components.new.needsLetters");
  if (label.length > 80) return $t("library.components.new.tooLong");
  if (props.make && (BUILTIN_COMPONENT_NAMES as readonly string[]).includes(name.value)) return $t("themes.components.isBuiltin");
  return isTaken(name.value) ? $t("library.components.new.taken") : null;
});
function startFrom(id: string) {
  form.start = id;
  if (form.label && form.label !== suggested) return;
  const example = STARTER_EXAMPLES.find((e) => e.id === id);
  suggested = example ? freeLabel(example.label, isTaken) : "";
  form.label = suggested;
}

const busy = ref(false);
async function create() {
  if (!name.value || problem.value || busy.value) return;
  busy.value = true;
  try {
    const label = form.label.trim();
    const example = STARTER_EXAMPLES.find((e) => e.id === form.start);
    const body = example
      ? { name: name.value, label, icon: example.icon, description: example.description, inline: example.inline, args: example.args, template: example.template, css: example.css }
      : { name: name.value, label, description: "", inline: false, args: [{ key: "title", label: $t("library.components.titleProperty"), kind: "text", default: label }], template: `<section>\n  <h4>{{ title }}</h4>\n</section>`, css: "h4 { margin: 0; }" };
    if (props.make) {
      props.make(body as NewComponent);
      open.value = false;
      return;
    }
    const row = await api<{ id: string }>("/api/components", { method: "POST", body });
    open.value = false;
    await load(true);
    await navigateTo(`/library/components/${row.id}${form.start === "describe" ? "?describe" : ""}`);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="$t('library.components.new.title')" size="lg">
    <form class="flex flex-col gap-4" @submit.prevent="create">
      <TextField
        v-model="form.label"
        :label="$t('app.common.name')"
        :placeholder="$t('library.components.new.example')"
        autofocus
        :error="problem"
        :help="name ? $t('library.components.new.insertedAs', { tag: `{{${tag}}}` }) : $t('library.components.new.nameAbout')"
      />
      <Field :label="$t('library.components.new.start')">
        <div class="grid gap-2 sm:grid-cols-2">
          <button
            v-for="o in starts"
            :key="o.id"
            type="button"
            :class="['rounded-sm border px-3 py-2.5 text-left transition-colors', form.start === o.id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover']"
            :aria-pressed="form.start === o.id"
            @click="startFrom(o.id)"
          >
            <span class="flex items-center gap-2 text-sm font-medium text-ink"><Icon :name="o.icon" :size="15" class="text-accent" />{{ o.label }}<Icon v-if="o.id === form.start" name="check" :size="15" class="ml-auto text-accent" /></span>
            <span class="mt-0.5 block text-xs text-muted">{{ o.description }}</span>
          </button>
        </div>
      </Field>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" :loading="busy" :disabled="!name || !!problem" @click="create">{{ $t(make ? "themes.components.create" : "library.components.new.create") }}</Button>
    </template>
  </Dialog>
</template>
