<script setup lang="ts">
import { computed } from "vue";
import { compactProps, resolveProps, type ComponentArg, type FieldDefinition } from "@flawtrail/core";
import { DatePicker, ColorField, Field, NumberField, Select, Switch, TextArea, TextField } from "@flawtrail/ui";
import RowsEditor from "./RowsEditor.vue";

// One form control per component argument. Every change emits the new props
// immediately, so the component in the document updates as you type.

const props = defineProps<{ args: ComponentArg[]; props: Record<string, unknown>; fieldDefs?: FieldDefinition[] }>();
const emit = defineEmits<{ update: [props: Record<string, unknown>] }>();

const values = computed(() => resolveProps(props.args, props.props));

const groups = computed(() => {
  const out: { name: string; args: ComponentArg[] }[] = [];
  for (const a of props.args) {
    const name = a.group ?? "";
    let g = out.find((x) => x.name === name);
    if (!g) out.push((g = { name, args: [] }));
    g.args.push(a);
  }
  return out;
});

function set(key: string, value: unknown) {
  emit("update", compactProps(props.args, { ...values.value, [key]: value }));
}

function str(v: unknown) {
  return v === null || v === undefined ? "" : String(v);
}
function num(v: unknown): number | null {
  const n = Number(v);
  return v === null || v === "" || Number.isNaN(n) ? null : n;
}
const fieldOptions = computed(() => (props.fieldDefs ?? []).map((f) => ({ label: f.label, value: f.key })));
</script>

<template>
  <div class="flex flex-col gap-5">
    <section v-for="g in groups" :key="g.name" class="flex flex-col gap-3.5">
      <h4 v-if="g.name" class="text-xs font-semibold text-muted">{{ g.name }}</h4>
      <template v-for="a in g.args" :key="a.key">
        <TextField v-if="a.kind === 'text'" :label="a.label" :help="a.help" :placeholder="a.placeholder" size="sm" :model-value="str(values[a.key])" @update:model-value="set(a.key, $event)" />
        <TextArea v-else-if="a.kind === 'textarea'" :label="a.label" :help="a.help" :placeholder="a.placeholder" :rows="3" :model-value="str(values[a.key])" @update:model-value="set(a.key, $event)" />
        <NumberField
          v-else-if="a.kind === 'number'"
          :label="a.label"
          :help="a.help"
          :min="a.min"
          :max="a.max"
          :step="a.step"
          :model-value="num(values[a.key])"
          @update:model-value="set(a.key, $event)"
        />
        <Switch v-else-if="a.kind === 'boolean'" :label="a.label" :help="a.help" :model-value="values[a.key] === true" @update:model-value="set(a.key, $event)" />
        <Select
          v-else-if="a.kind === 'select'"
          :label="a.label"
          :help="a.help"
          size="sm"
          :options="(a.options ?? []).map((o) => ({ label: o.label, value: String(o.value) }))"
          :model-value="str(values[a.key])"
          @update:model-value="set(a.key, $event)"
        />
        <ColorField v-else-if="a.kind === 'color'" :label="a.label" :help="a.help" :model-value="str(values[a.key]) || '#1f5a6e'" @update:model-value="set(a.key, $event)" />
        <DatePicker v-else-if="a.kind === 'date'" :label="a.label" :help="a.help" :model-value="str(values[a.key])" @update:model-value="set(a.key, $event)" />
        <Select
          v-else-if="a.kind === 'field'"
          :label="a.label"
          :help="a.help ?? 'Shows the value of a document field.'"
          size="sm"
          placeholder="Choose a field"
          :options="fieldOptions"
          :model-value="str(values[a.key])"
          @update:model-value="set(a.key, $event)"
        />
        <Field v-else-if="a.kind === 'rows'" :label="a.label" :help="a.help">
          <RowsEditor
            :columns="a.columns ?? []"
            :model-value="(values[a.key] as Record<string, unknown>[]) ?? []"
            @update:model-value="set(a.key, $event)"
          />
        </Field>
      </template>
    </section>
  </div>
</template>
