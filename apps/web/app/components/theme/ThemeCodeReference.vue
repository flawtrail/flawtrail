<script setup lang="ts">
import { THEME_SECTIONS, THEME_TOKEN_FIELDS } from "@flawtrail/core";
import { THEME_HELPERS, THEME_REFERENCE } from "@flawtrail/renderer";
import { SCOPE_REFERENCE, TEMPLATE_REFERENCE } from "@flawtrail/renderer/custom";

// What the open file can use, beside the editor.
const props = defineProps<{ file: string }>();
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
const groups = computed<{ title: string; rows: Row[] }[]>(() => {
  if (props.file === "settings.json") return SETTINGS;
  const values = { title: "Values", rows: [...THEME_REFERENCE.scope.map(row), ...SCOPE_REFERENCE.filter((s) => !s.name.startsWith("props")).map(row)] };
  const helpers = { title: "Helpers", rows: [...THEME_HELPERS.map(syntax), ...TEMPLATE_REFERENCE.helpers.map(syntax)] };
  if (props.file === "styles.css") return [{ title: "CSS templates", rows: THEME_REFERENCE.css.map(row) }, values, helpers];
  return [
    { title: "Templates", rows: THEME_REFERENCE.templates.map(row) },
    { title: "Engine tags", rows: THEME_REFERENCE.tags.map(row) },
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
      <dl class="flex flex-col gap-2.5">
        <div v-for="r in g.rows" :key="r.name">
          <dt class="font-mono text-xs text-ink">{{ r.name }}</dt>
          <dd class="max-w-[70ch] text-xs text-muted">{{ r.description }}</dd>
        </div>
      </dl>
    </section>
  </div>
</template>
