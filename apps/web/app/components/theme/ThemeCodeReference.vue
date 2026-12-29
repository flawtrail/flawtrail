<script setup lang="ts">
import { ARG_KINDS, THEME_SECTIONS, THEME_TOKEN_FIELDS, type ThemeCode } from "@flawtrail/core";
import { THEME_HELPERS, THEME_REFERENCE } from "@flawtrail/renderer";
import { SCOPE_REFERENCE, TEMPLATE_REFERENCE } from "@flawtrail/renderer/custom";
import { themeReferenceParts } from "@flawtrail/renderer/theme-reference";

// What the open file can use, beside the editor.
const props = defineProps<{ file: string; code: ThemeCode }>();
const component = computed(() => componentOf(props.file));
type Row = { name: string; description: string };
const row = (r: { name: string; description: string }): Row => ({ name: r.name, description: r.description });
const syntax = (r: { syntax: string; description: string }): Row => ({ name: r.syntax, description: r.description });

const SETTINGS: { title: string; rows: Row[] }[] = [
  {
    title: "Groups",
    rows: [
      { name: '{ "builtin": "colors" }', description: `A whole built-in section: ${THEME_SECTIONS.join(", ")}.` },
      { name: '{ "title", "fields": [] }', description: "A group of your own. Groups with the same \"section\" share one menu entry; \"icon\" and \"description\" are optional." },
    ],
  },
  {
    title: "Fields",
    rows: [
      { name: '{ "token": "identity.companyName" }', description: "A built-in value, with its usual control. \"label\" and \"help\" can be replaced." },
      { name: '{ "key", "label", "type", "default" }', description: "A value of the theme's own. Templates read it as s.key." },
      { name: "color, font, image", description: "A colour, a typeface or an uploaded picture. Images have no default." },
      { name: "text, textarea, boolean", description: "A line of text, several lines, or a switch." },
      { name: "number", description: "Takes min, max, step and unit." },
      { name: "select", description: 'Takes "options": [{ "label", "value" }].' },
      { name: "corner, sides", description: 'top-left … bottom-right, or any of top, right, bottom and left ("top,left").' },
    ],
  },
  { title: "Built-in values", rows: Object.entries(THEME_TOKEN_FIELDS).map(([name, f]) => ({ name, description: f.label })) },
];
const ABOUT: { title: string; rows: Row[] }[] = [
  {
    title: $t("themes.reference.json"),
    rows: [
      { name: '"label", "description", "icon"', description: $t("themes.reference.jsonLabel") },
      { name: '"inline": true', description: $t("themes.reference.jsonInline") },
      { name: '"properties": [{ "key", "label", "kind", "default" }]', description: $t("themes.reference.jsonProperties", { kinds: ARG_KINDS.join(", ") }) },
    ],
  },
];
const groups = computed<{ title: string; about?: string; rows: Row[] }[]>(() => {
  if (props.file === "settings.json") return SETTINGS;
  if (component.value?.part === "json") return ABOUT;
  const values = { title: "Values", rows: [...THEME_REFERENCE.scope.map(row), ...SCOPE_REFERENCE.filter((s) => !s.name.startsWith("props")).map(row)] };
  const helpers = { title: "Helpers", rows: [...THEME_HELPERS.map(syntax), ...TEMPLATE_REFERENCE.helpers.map(syntax)] };
  if (props.file === "styles.css") return [{ title: "CSS templates", rows: THEME_REFERENCE.css.map(row) }, values, helpers];
  const own = component.value?.name ?? "";
  const word = component.value ? component.value.part === "docx.vue" : withoutWord(props.file) !== props.file;
  return [
    ...(word ? themeReferenceParts("word").word!.map((p) => ({ title: p.title, rows: p.entries })) : []),
    ...(own
      ? [{ title: $t(isBuiltinComponent(own) ? "themes.reference.builtin" : "themes.reference.properties"), about: $t(isBuiltinComponent(own) ? "themes.reference.builtinAbout" : "themes.reference.propertiesAbout"), rows: componentValues(props.code, own).map((v) => ({ name: v.path, description: [v.type, v.description, ...(v.options ? [v.options.join(", ")] : [])].join(". ") })) }]
      : [{ title: "Templates", rows: THEME_REFERENCE.templates.map(row) }]),
    // A component is a part of a page: the tags for whole pages don't work in it.
    { title: "Engine tags", rows: THEME_REFERENCE.tags.filter((r) => !own || /report-(?:rich|code)/.test(r.name)).map(row) },
    values,
    { title: "Syntax", rows: TEMPLATE_REFERENCE.directives.map(syntax) },
    helpers,
  ];
});
</script>

<template>
  <div class="px-5 py-4 [overflow-wrap:anywhere]">
    <section v-for="g in groups" :key="g.title" class="mb-6">
      <h3 class="mb-2 text-sm font-semibold text-ink">{{ g.title }}</h3>
      <p v-if="g.about" class="mb-2 max-w-[70ch] text-xs text-muted">{{ g.about }}</p>
      <dl class="flex flex-col gap-2.5">
        <div v-for="r in g.rows" :key="r.name">
          <dt class="font-mono text-xs text-ink">{{ r.name }}</dt>
          <dd class="max-w-[70ch] text-xs text-muted">{{ r.description }}</dd>
        </div>
      </dl>
    </section>
  </div>
</template>
