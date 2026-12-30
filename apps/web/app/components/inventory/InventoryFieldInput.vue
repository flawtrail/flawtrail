<script setup lang="ts">
import { Checkbox, DatePicker, Field, Icon, Select, TextArea, TextField } from "@flawtrail/ui";
import type { AssetFieldType } from "@flawtrail/core/inventory";
import type { FoundParty } from "~/utils/parties";

// One field of an asset, to fill in. The kinds of field are those of packages/core/src/inventory/fields.ts. People and
// groups are a list, also where there is room for only one.
export interface InputField { key: string; label: string; type: AssetFieldType; options: string[]; unit: string; help: string; multiple: boolean; required: boolean }
interface WhoChosen { id: string; name: string; kind: string }

const props = defineProps<{ field: InputField; customer: string | null; systems?: { id: string; name: string }[]; error?: string | null }>();
const model = defineModel<unknown>();
const label = computed(() => (props.field.required ? $t("inventory.form.required", { field: props.field.label }) : props.field.label));
const is = (...types: AssetFieldType[]) => types.includes(props.field.type);

/** Several in one line, with commas between them. */
const line = computed({
  get: () => (Array.isArray(model.value) ? model.value.join(", ") : model.value === null || model.value === undefined ? "" : String(model.value)),
  set: (v: string | number | null) => (model.value = props.field.multiple && !is("number") ? String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean) : v),
});
const one = computed({ get: () => (model.value === null || model.value === undefined ? "" : String(model.value)), set: (v: string | null | undefined) => (model.value = v || null) });
const day = computed({ get: () => String(model.value ?? "").slice(0, 10), set: (v: string | null) => (model.value = v || null) });
const yesNo = computed({ get: () => (model.value === true ? "yes" : model.value === false ? "no" : ""), set: (v: string | null | undefined) => (model.value = v === "yes" ? true : v === "no" ? false : null) });
const many = computed<unknown[]>(() => (Array.isArray(model.value) ? model.value : []));
const tick = (o: string, on: boolean) => (model.value = props.field.options.filter((x) => (x === o ? on : many.value.includes(x))));

const who = computed(() => many.value as WhoChosen[]);
const except = computed(() => who.value.filter((w) => w.id).map((w) => ({ kind: w.kind === "group" ? ("group" as const) : ("person" as const), id: w.id })));
function add(p: FoundParty) {
  const next = { id: p.id, name: p.name, kind: p.kind === "group" ? "group" : "human" };
  model.value = props.field.multiple ? [...who.value, next] : [next];
}
const empty = computed(() => ({ value: "", label: $t("inventory.form.nothing") }));
</script>

<template>
  <Field v-if="is('person', 'group')" :label="label" :help="field.help" :error="error">
    <ul v-if="who.length" class="mb-2 flex flex-wrap gap-1.5">
      <li v-for="(w, i) in who" :key="w.id || w.name" class="inline-flex min-w-0 items-center gap-1.5 rounded-sm bg-sunken py-1 pr-1 pl-2 text-sm">
        <PersonAvatar v-if="w.id" :person="w" :size="18" /><span class="min-w-0 truncate">{{ w.name }}</span>
        <button type="button" class="grid size-6 place-items-center rounded-xs text-muted hover:bg-hover hover:text-ink" :aria-label="$t('inventory.form.takeOff', { name: w.name })" @click="model = who.filter((_, at) => at !== i)"><Icon name="x" :size="13" /></button>
      </li>
    </ul>
    <PartySearch v-if="field.multiple || !who.length" :label="field.label" :placeholder="$t(field.type === 'group' ? 'inventory.form.findGroup' : 'inventory.form.findWho')" :only="field.type === 'group' ? 'groups' : undefined" :customer="customer ?? 'own'" :except="except" @pick="add" />
  </Field>
  <Field v-else-if="is('multiselect')" :label="label" :help="field.help" :error="error">
    <div class="flex flex-wrap gap-x-5 gap-y-2"><Checkbox v-for="o in field.options" :key="o" :model-value="many.includes(o)" :label="o" @update:model-value="(on: boolean) => tick(o, on)" /></div>
  </Field>
  <Select v-else-if="is('select')" v-model="one" :label="label" :help="field.help" :error="error" :options="[empty, ...field.options.map((o) => ({ value: o, label: o }))]" />
  <Select v-else-if="is('system') && systems && !field.multiple" v-model="one" :label="label" :help="field.help" :error="error" :options="[empty, ...systems.map((s) => ({ value: s.id, label: s.name }))]" />
  <Select v-else-if="is('boolean')" v-model="yesNo" :label="label" :help="field.help" :error="error" :options="[empty, { value: 'yes', label: $t('inventory.value.yes') }, { value: 'no', label: $t('inventory.value.no') }]" />
  <DatePicker v-else-if="is('date', 'timestamp')" v-model="day" :label="label" :help="field.help" :error="error" />
  <TextArea v-else-if="is('longtext')" v-model="one" :label="label" :help="field.help" :error="error" :rows="3" :maxlength="20000" autosize />
  <TextField
    v-else
    v-model="line"
    :label="label"
    :help="field.help || (field.multiple ? $t('inventory.form.commas') : undefined)"
    :error="error"
    :suffix="field.unit || undefined"
    :inputmode="is('number') ? 'decimal' : is('url') ? 'url' : 'text'"
    :placeholder="is('ip') ? '10.42.16.24' : is('cidr') ? '10.42.0.0/16' : is('domain') ? 'portal.example.com' : is('url') ? 'https://' : undefined"
  />
</template>
