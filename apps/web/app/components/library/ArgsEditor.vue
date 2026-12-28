<script setup lang="ts">
import { ARG_KINDS, type ArgKind, type ComponentArg, type FieldDefinition, type RowColumn } from "@flawtrail/core";
import { RowsEditor } from "@flawtrail/editor";

// The properties a custom component takes. Each becomes a control in the
// tester's properties panel and a variable in the template.

const args = defineModel<ComponentArg[]>({ required: true });
defineProps<{ fieldDefs: FieldDefinition[] }>();

const KIND: Record<ArgKind, { label: string; icon: string; help: string }> = {
  text: { label: "Text", icon: "type", help: "One line of text" },
  textarea: { label: "Long text", icon: "text", help: "Several lines" },
  number: { label: "Number", icon: "hash", help: "With optional limits" },
  boolean: { label: "Yes / no", icon: "toggle-left", help: "A switch" },
  select: { label: "Choice", icon: "list", help: "One of a fixed list" },
  color: { label: "Colour", icon: "palette", help: "Theme colours or any hex" },
  date: { label: "Date", icon: "calendar", help: "A calendar date" },
  rows: { label: "Rows", icon: "table", help: "A list with columns, like a small table" },
  field: { label: "Engagement field", icon: "braces", help: "Which engagement field to show" },
};
const COLUMN_KINDS: RowColumn["kind"][] = ["text", "number", "select", "date", "color"];

const open = ref<number | null>(null);

function camel(label: string): string {
  const words = label
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const key = words.map((w, i) => (i ? w[0]!.toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join("");
  return /^[a-zA-Z]/.test(key) ? key.slice(0, 40) : `p${key}`.slice(0, 40);
}
function uniqueKey(base: string, skip: number): string {
  let k = base || "value";
  let n = 2;
  while (args.value.some((a, i) => i !== skip && a.key === k)) k = `${base}${n++}`;
  return k;
}

function patch(i: number, p: Partial<ComponentArg>) {
  const next = [...args.value];
  next[i] = { ...next[i]!, ...p };
  // Clean up keys the new kind doesn't use.
  const a = next[i]!;
  if (p.kind) {
    delete a.default;
    if (a.kind !== "select") delete a.options;
    if (a.kind !== "number") (delete a.min, delete a.max, delete a.step);
    if (a.kind !== "rows") delete a.columns;
    if (a.kind === "select") a.options = a.options?.length ? a.options : [{ label: "First", value: "first" }, { label: "Second", value: "second" }];
    if (a.kind === "rows") a.columns = a.columns?.length ? a.columns : [{ key: "label", label: "Label", kind: "text" }, { key: "value", label: "Value", kind: "number" }];
  }
  args.value = next;
}
function setLabel(i: number, label: string) {
  const a = args.value[i]!;
  // The key follows the label while it still matches what the label would give.
  const follows = a.key === uniqueKey(camel(a.label), i) || a.key === camel(a.label);
  patch(i, follows ? { label, key: uniqueKey(camel(label), i) } : { label });
}
function add() {
  const key = uniqueKey("value", -1);
  args.value = [...args.value, { key, label: key === "value" ? "Value" : key, kind: "text" }];
  open.value = args.value.length - 1;
}
function remove(i: number) {
  args.value = args.value.filter((_, j) => j !== i);
  open.value = null;
}
function move(i: number, d: -1 | 1) {
  const j = i + d;
  if (j < 0 || j >= args.value.length) return;
  const next = [...args.value];
  [next[i], next[j]] = [next[j]!, next[i]!];
  args.value = next;
  if (open.value === i) open.value = j;
}

// Choices are edited as lines: "Label" or "Label = value".
function optionsText(a: ComponentArg) {
  return (a.options ?? []).map((o) => (o.value === slug(o.label) ? o.label : `${o.label} = ${o.value}`)).join("\n");
}
function slug(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}
function setOptions(i: number, text: string) {
  const options = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 60)
    .map((l) => {
      const [label, value] = l.split(/\s*=\s*/, 2);
      return { label: label!.slice(0, 80), value: (value || slug(label!) || label!).slice(0, 80) };
    });
  patch(i, { options });
}

function setColumn(i: number, c: number, p: Partial<RowColumn>) {
  const cols = [...(args.value[i]!.columns ?? [])];
  const next = { ...cols[c]!, ...p };
  if (p.label !== undefined && (cols[c]!.key === camel(cols[c]!.label).replace(/-/g, "_") || !cols[c]!.key)) next.key = camel(p.label).replace(/-/g, "_").slice(0, 30) || "col";
  cols[c] = next;
  patch(i, { columns: cols });
}
function addColumn(i: number) {
  const cols = args.value[i]!.columns ?? [];
  patch(i, { columns: [...cols, { key: `col${cols.length + 1}`, label: `Column ${cols.length + 1}`, kind: "text" }] });
}
function removeColumn(i: number, c: number) {
  patch(i, { columns: (args.value[i]!.columns ?? []).filter((_, j) => j !== c) });
}

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const num = (v: unknown) => (v === undefined || v === null || v === "" ? null : Number(v));
</script>

<template>
  <div class="flex flex-col">
    <ol v-if="args.length" class="divide-y divide-line border-y border-line">
      <li v-for="(a, i) in args" :key="i">
        <div class="group flex items-center gap-2 py-2 pl-1 pr-1 max-sm:gap-1 max-sm:[&>button]:min-h-10 max-sm:[&>button]:min-w-9">
          <button type="button" class="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm px-1.5 py-1 text-left hover:bg-hover" :aria-expanded="open === i" @click="open = open === i ? null : i">
            <Icon :name="KIND[a.kind].icon" :size="14" class="shrink-0 text-muted" />
            <span class="min-w-0 flex-1 text-sm sm:contents">
              <span class="block font-medium text-ink [overflow-wrap:anywhere] sm:truncate">{{ a.label }}</span>
              <code class="font-mono text-xs text-muted [overflow-wrap:anywhere] sm:truncate">{{ a.key }}</code>
              <span class="ml-auto shrink-0 text-xs text-muted"><span class="sm:hidden"> · </span>{{ KIND[a.kind].label }}</span>
            </span>
            <Icon name="chevron-down" :size="14" :class="['shrink-0 text-faint transition-transform', open === i && 'rotate-180']" />
          </button>
          <Button size="xs" variant="ghost" square icon="arrow-up" aria-label="Move up" :disabled="i === 0" @click="move(i, -1)" />
          <Button size="xs" variant="ghost" square icon="arrow-down" aria-label="Move down" :disabled="i === args.length - 1" @click="move(i, 1)" />
        </div>

        <div v-if="open === i" class="grid gap-3 px-1 pb-4 sm:grid-cols-2 sm:pl-8 sm:pr-2">
          <TextField :model-value="a.label" label="Label" size="sm" @update:model-value="(v) => setLabel(i, String(v ?? ''))" />
          <TextField
            :model-value="a.key"
            label="Name in the template"
            size="sm"
            input-class="font-mono text-xs"
            :error="/^[a-zA-Z][a-zA-Z0-9_-]{0,40}$/.test(a.key) ? (args.some((b, j) => j !== i && b.key === a.key) ? 'Another property has this name' : undefined) : 'Start with a letter; letters, digits, - and _'"
            @update:model-value="(v) => patch(i, { key: String(v ?? '') })"
          />
          <Select
            :model-value="a.kind"
            label="Type"
            size="sm"
            :options="ARG_KINDS.map((k) => ({ label: KIND[k].label, value: k, icon: KIND[k].icon, description: KIND[k].help }))"
            @update:model-value="(v) => v && patch(i, { kind: v as ArgKind })"
          />
          <TextField :model-value="a.group ?? ''" label="Group" size="sm" placeholder="Optional heading in the panel" @update:model-value="(v) => patch(i, { group: String(v ?? '') || undefined })" />
          <TextField :model-value="a.help ?? ''" label="Help" size="sm" class="sm:col-span-2" placeholder="Shown under the control" @update:model-value="(v) => patch(i, { help: String(v ?? '') || undefined })" />

          <!-- Default value, by kind -->
          <template v-if="a.kind === 'text' || a.kind === 'textarea'">
            <TextField :model-value="str(a.default)" label="Default" size="sm" @update:model-value="(v) => patch(i, { default: String(v ?? '') || undefined })" />
            <TextField :model-value="a.placeholder ?? ''" label="Placeholder" size="sm" @update:model-value="(v) => patch(i, { placeholder: String(v ?? '') || undefined })" />
          </template>
          <template v-else-if="a.kind === 'number'">
            <NumberField :model-value="num(a.default)" label="Default" @update:model-value="(v) => patch(i, { default: v ?? undefined })" />
            <div class="grid grid-cols-3 gap-2">
              <NumberField :model-value="a.min ?? null" label="Min" @update:model-value="(v) => patch(i, { min: v ?? undefined })" />
              <NumberField :model-value="a.max ?? null" label="Max" @update:model-value="(v) => patch(i, { max: v ?? undefined })" />
              <NumberField :model-value="a.step ?? null" label="Step" @update:model-value="(v) => patch(i, { step: v ?? undefined })" />
            </div>
          </template>
          <Switch v-else-if="a.kind === 'boolean'" :model-value="a.default === true" label="On by default" @update:model-value="(v) => patch(i, { default: v })" />
          <template v-else-if="a.kind === 'select'">
            <TextArea :model-value="optionsText(a)" label="Options" :rows="4" help="One per line. Write “Label = value” to set the value." @update:model-value="(v) => setOptions(i, String(v ?? ''))" />
            <Select
              :model-value="str(a.default ?? a.options?.[0]?.value)"
              label="Default"
              size="sm"
              :options="(a.options ?? []).map((o) => ({ label: o.label, value: o.value }))"
              @update:model-value="(v) => patch(i, { default: v ?? undefined })"
            />
          </template>
          <ColorField v-else-if="a.kind === 'color'" :model-value="str(a.default)" label="Default" compact @update:model-value="(v) => patch(i, { default: v || undefined })" />
          <DatePicker v-else-if="a.kind === 'date'" :model-value="str(a.default)" label="Default" @update:model-value="(v) => patch(i, { default: String(v ?? '') || undefined })" />
          <Select
            v-else-if="a.kind === 'field'"
            :model-value="str(a.default)"
            label="Default field"
            size="sm"
            :options="[{ label: 'None', value: '' }, ...fieldDefs.map((f) => ({ label: f.label, value: f.key }))]"
            @update:model-value="(v) => patch(i, { default: v || undefined })"
          />
          <div v-else-if="a.kind === 'rows'" class="flex flex-col gap-3 sm:col-span-2">
            <Field label="Columns">
              <div class="flex flex-col gap-1.5">
                <div v-for="(c, ci) in a.columns ?? []" :key="ci" class="grid grid-cols-2 items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_auto]">
                  <TextField :model-value="c.label" size="sm" aria-label="Column label" @update:model-value="(v) => setColumn(i, ci, { label: String(v ?? '') })" />
                  <TextField :model-value="c.key" size="sm" aria-label="Column name" input-class="font-mono text-xs" @update:model-value="(v) => setColumn(i, ci, { key: String(v ?? '') })" />
                  <Select :model-value="c.kind" size="xs" :options="COLUMN_KINDS.map((k) => ({ label: KIND[k as ArgKind].label, value: k! }))" aria-label="Column type" @update:model-value="(v) => v && setColumn(i, ci, { kind: v as RowColumn['kind'] })" />
                  <Button size="xs" variant="ghost" square icon="x" aria-label="Remove column" :disabled="(a.columns?.length ?? 0) < 2" @click="removeColumn(i, ci)" />
                </div>
                <Button size="xs" variant="ghost" icon="plus" class="self-start" :disabled="(a.columns?.length ?? 0) >= 12" @click="addColumn(i)">Column</Button>
              </div>
            </Field>
            <Field label="Default rows" help="The rows a new component starts with.">
              <RowsEditor :model-value="(a.default as Record<string, unknown>[] | undefined) ?? []" :columns="a.columns ?? []" @update:model-value="(v) => patch(i, { default: v })" />
            </Field>
          </div>

          <div class="flex justify-end sm:col-span-2">
            <Button size="xs" variant="ghost" icon="trash-2" class="text-danger" @click="remove(i)">Remove property</Button>
          </div>
        </div>
      </li>
    </ol>
    <p v-else class="rounded-sm bg-sunken px-3 py-3 text-sm text-muted">No properties yet. Add one for each value a tester should be able to change.</p>
    <Button size="sm" variant="secondary" icon="plus" class="mt-3 self-start" :disabled="args.length >= 40" @click="add">Add property</Button>
  </div>
</template>
