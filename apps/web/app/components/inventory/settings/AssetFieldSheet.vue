<script setup lang="ts">
import { Button, Checkbox, ErrorText, Field, NumberField, Segmented, Select, Sheet, Switch, TextArea, TextField, toast } from "@flawtrail/ui";
import { ASSET_FIELD_TYPES, CAN_BE_MANY, SOURCE_KINDS, THING_TYPES, canBecome, isWho, type AssetFieldType, type SourceKind, type ThingType } from "@flawtrail/core/inventory";
import type { InputField } from "../InventoryFieldInput.vue";

// A field for assets, new or not, with what it will look like at the bottom: the same input as on an asset, so it can be tried.
const props = defineProps<{ field: AssetFieldRow | null; taken: string[] }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [] }>();

const blank = () => ({
  label: "", key: "", type: "text" as AssetFieldType, appliesTo: [] as ThingType[], required: false, multiple: false, options: "", unit: "", help: "",
  shared: false, filterable: false, sources: [] as SourceKind[], min: "", max: "", maxLength: "", startsWith: "",
});
const form = reactive(blank());
/** What a new asset has in it before anybody fills it in. */
const preset = ref<unknown>(null);
const tried = ref<unknown>(null);
const keyTouched = ref(false);
const kinds = ref<"all" | "some">("all");
const from = ref<"all" | "some">("all");
const busy = ref(false);
const error = ref("");

watch(open, (on) => {
  if (!on) return;
  const f = props.field;
  Object.assign(form, blank(), f && { label: f.label, key: f.key, type: f.type, appliesTo: [...f.appliesTo], required: f.required, multiple: f.multiple, options: f.options.join("\n"), unit: f.unit, help: f.help, shared: f.shared, filterable: f.filterable, sources: [...f.sources], min: String(f.rules.min ?? ""), max: String(f.rules.max ?? ""), maxLength: String(f.rules.maxLength ?? ""), startsWith: f.rules.startsWith ?? "" });
  [preset.value, tried.value, keyTouched.value, kinds.value, from.value, error.value] = [f?.preset ?? null, null, false, f?.appliesTo.length ? "some" : "all", f?.sources.length ? "some" : "all", ""];
  impact.value = null;
});
// The key follows the name until somebody writes one.
watch(() => form.label, (l) => { if (!props.field && !keyTouched.value) form.key = fieldKey(l); });
watch(() => form.type, () => ([preset.value, tried.value] = [null, null]), { flush: "sync" });
watch(() => form.multiple, () => ([preset.value, tried.value] = [null, null]), { flush: "sync" });

const chooses = computed(() => form.type === "select" || form.type === "multiselect");
const options = computed(() => (chooses.value ? form.options.split("\n").map((o) => o.trim()).filter(Boolean) : []));
const isText = computed(() => ["text", "longtext", "url"].includes(form.type));
const mayHaveDefault = computed(() => !isWho(form.type) && form.type !== "system" && form.type !== "asset");
const types = computed(() => ASSET_FIELD_TYPES.filter((t) => !props.field || (props.field.builtIn ? t === props.field.type : canBecome(props.field.type as AssetFieldType, t))).map((t) => ({ value: t, label: fieldTypeName(t), icon: fieldTypeIcon(t) })));
/** Undefined: nothing is written there. NaN: something that isn't a number. */
const numberIn = (v: string) => (v.trim() ? Number(v.trim().replace(",", ".")) : undefined);
const rules = computed(() => ({
  ...(form.type === "number" && { min: numberIn(form.min), max: numberIn(form.max) }),
  ...(isText.value && { maxLength: numberIn(form.maxLength), ...(form.startsWith.trim() && form.type !== "longtext" && { startsWith: form.startsWith.trim() }) }),
}));
const body = computed(() => ({
  key: form.key, label: form.label.trim(), type: form.type, help: form.help.trim(), required: form.required, options: options.value, unit: form.type === "number" ? form.unit.trim() : "",
  appliesTo: kinds.value === "all" ? [] : form.appliesTo, multiple: form.multiple && CAN_BE_MANY.includes(form.type), shared: form.shared, filterable: form.filterable,
  sources: from.value === "all" ? [] : form.sources, rules: rules.value, ...(mayHaveDefault.value && preset.value !== null && preset.value !== "" && { preset: preset.value }),
}));

const keyError = computed(() => (props.field ? null : props.taken.includes(form.key) ? $t("inventory.settings.fields.keyTaken") : form.key && !/^[a-z][a-z0-9_]{0,40}$/.test(form.key) ? $t("inventory.settings.fields.keyHelp") : null));
const twice = computed(() => new Set(options.value.map((o) => o.toLowerCase())).size !== options.value.length);
const optionsError = computed(() => (chooses.value && twice.value ? $t("inventory.settings.fields.twice") : null));
const isNumber = (n: number | undefined) => n === undefined || Number.isFinite(n);
const rangeError = computed(() => {
  const { min, max } = rules.value;
  return !isNumber(min) || !isNumber(max) ? $t("inventory.settings.fields.notNumber") : min !== undefined && max !== undefined && min > max ? $t("inventory.settings.fields.range") : null;
});
const lengthError = computed(() => { const n = rules.value.maxLength; return n === undefined || (Number.isInteger(n) && n >= 1 && n <= 20_000) ? null : $t("inventory.settings.fields.lengthHelp"); });
const ready = computed(() => !!form.label.trim() && !!form.key && !keyError.value && !optionsError.value && !rangeError.value && !lengthError.value && (!chooses.value || !!options.value.length) && (kinds.value === "all" || !!form.appliesTo.length) && (from.value === "all" || !!form.sources.length));

// ── What a change does to the values that are there ──
type Impact = { used: number; converts: boolean; misfits: number; examples: string[]; hidden: number };
const impact = ref<Impact | null>(null);
let asked = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Only these can do something to a value. A name, a help text or who sees it never does. */
const touches = computed(() => JSON.stringify([body.value.type, body.value.multiple, body.value.options, body.value.appliesTo, body.value.rules]));
watch([touches, ready], () => {
  clearTimeout(timer);
  const mine = ++asked;
  const f = props.field;
  if (!open.value || !f?.usedIn || !ready.value) return;
  timer = setTimeout(async () => {
    const r = await api<{ impact: Impact }>(`/api/inventory/settings/fields/${f.id}`, { method: "PUT", body: { field: body.value, preview: true }, quiet: true }).catch(() => null);
    if (mine === asked) impact.value = r?.impact ?? null;
  }, 300);
});
const stops = computed(() => !!impact.value?.converts && impact.value.misfits > 0);
const consequences = computed(() => {
  const i = impact.value;
  if (!i) return [];
  const examples = i.examples.length ? ` ${$t("inventory.settings.fields.examples", { values: i.examples.join(", ") })}` : "";
  return [
    stops.value && $t("inventory.settings.fields.cantBecome", { count: i.misfits }) + examples,
    i.converts && !i.misfits && i.used && $t("inventory.settings.fields.becomes", { count: i.used }),
    !i.converts && i.misfits && $t("inventory.settings.fields.misfits", { count: i.misfits }) + examples,
    i.hidden && $t("inventory.settings.fields.hidden", { count: i.hidden }),
  ].filter((x): x is string => !!x);
});

async function save() {
  if (!ready.value || stops.value || busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    if (props.field) await api(`/api/inventory/settings/fields/${props.field.id}`, { method: "PUT", body: { field: body.value }, quiet: true });
    else await api("/api/inventory/settings/fields", { method: "POST", body: body.value, quiet: true });
    toast.success($t(props.field ? "inventory.settings.fields.saved" : "inventory.settings.fields.created", { name: body.value.label }));
    open.value = false;
    emit("saved");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

const shown = computed<InputField>(() => ({ ...body.value, label: body.value.label || $t("inventory.settings.fields.new"), help: body.value.help }));
const asDefault = computed<InputField>(() => ({ ...shown.value, label: $t("inventory.settings.fields.default"), help: $t("inventory.settings.fields.defaultHelp"), required: false }));
const several = computed(() => (form.type === "person" ? "person" : form.type === "group" ? "group" : "other"));
const flip = <T extends string>(list: T[], v: T, on: boolean, order: readonly T[]) => order.filter((x) => (x === v ? on : list.includes(x)));
const KINDS_OF_SOURCE = SOURCE_KINDS.filter((k) => k !== "manual");
</script>

<template>
  <Sheet v-model:open="open" :title="field ? $t('inventory.settings.fields.editTitle', { name: field.label }) : $t('inventory.settings.fields.new')" width-class="w-[min(100vw,460px)]">
    <form class="flex min-h-full flex-col" @submit.prevent="save">
      <div class="flex flex-1 flex-col gap-4 px-5 pt-4 pb-6">
        <TextField v-model="form.label" :label="$t('inventory.settings.fields.name')" :maxlength="80" required autofocus />
        <TextField v-model="form.key" :label="$t('inventory.settings.fields.key')" input-class="font-mono text-xs" :maxlength="41" :disabled="!!field" :help="field ? $t('inventory.settings.fields.keyStays') : $t('inventory.settings.fields.keyFor')" :error="keyError" @update:model-value="keyTouched = true" />
        <Select v-model="form.type" :label="$t('inventory.settings.fields.type')" :options="types" :disabled="types.length < 2" :help="field?.builtIn ? $t('inventory.settings.fields.typeStays') : types.length < 2 ? $t('inventory.settings.fields.typeOnly') : undefined" />
        <TextArea v-if="chooses" v-model="form.options" :label="$t('inventory.settings.fields.options')" :help="$t('inventory.settings.fields.optionsHelp')" :error="optionsError" :rows="4" autosize />
        <TextField v-if="form.type === 'number'" v-model="form.unit" :label="$t('inventory.settings.fields.unit')" :maxlength="20" class="max-w-40" />
        <Field :label="$t('inventory.settings.fields.appliesTo')">
          <Segmented v-model="kinds" full :options="[{ value: 'all', label: $t('inventory.settings.fields.allAssets') }, { value: 'some', label: $t('inventory.settings.fields.someAssets') }]" />
          <div v-if="kinds === 'some'" class="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-2"><Checkbox v-for="t in THING_TYPES.slice(0, 6)" :key="t" :model-value="form.appliesTo.includes(t)" :label="$t(`inventory.settings.types.name.${t}`)" @update:model-value="(on: boolean) => (form.appliesTo = flip(form.appliesTo, t, on, THING_TYPES))" /></div>
        </Field>
        <div class="flex flex-col gap-3">
          <Switch v-model="form.required" :label="$t('inventory.settings.fields.required')" :help="$t('inventory.settings.fields.requiredHelp')" />
          <Switch v-if="CAN_BE_MANY.includes(form.type)" v-model="form.multiple" :disabled="field?.builtIn" :label="$t(`inventory.settings.fields.several.${several}`)" />
          <Switch v-model="form.filterable" :label="$t('inventory.settings.fields.filterable')" :help="$t('inventory.settings.fields.filterableHelp')" />
          <Switch v-model="form.shared" :label="$t('inventory.settings.fields.shared')" :help="$t('inventory.settings.fields.sharedHelp')" />
        </div>
        <TextField v-model="form.help" :label="$t('inventory.settings.fields.helpText')" :placeholder="$t('inventory.settings.fields.helpPlaceholder')" :maxlength="300" />
        <Field v-if="form.type === 'number'" :label="$t('inventory.settings.fields.limits')" :error="rangeError">
          <div class="grid grid-cols-2 gap-3">
            <TextField v-model="form.min" inputmode="decimal" :placeholder="$t('inventory.settings.fields.min')" :aria-label="$t('inventory.settings.fields.min')" />
            <TextField v-model="form.max" inputmode="decimal" :placeholder="$t('inventory.settings.fields.max')" :aria-label="$t('inventory.settings.fields.max')" />
          </div>
        </Field>
        <div v-if="isText" class="grid grid-cols-2 items-start gap-3">
          <TextField v-if="form.type !== 'longtext'" v-model="form.startsWith" :label="$t('inventory.settings.fields.startsWith')" :placeholder="form.type === 'url' ? 'https://' : ''" :maxlength="100" />
          <TextField v-model="form.maxLength" inputmode="numeric" :label="$t('inventory.settings.fields.maxLength')" :error="lengthError" />
        </div>
        <Field :label="$t('inventory.settings.fields.sources')" :help="$t('inventory.settings.fields.sourcesHelp')">
          <Segmented v-model="from" full :options="[{ value: 'all', label: $t('inventory.settings.fields.allSources') }, { value: 'some', label: $t('inventory.settings.fields.someSources') }]" />
          <div v-if="from === 'some'" class="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-2"><Checkbox v-for="k in KINDS_OF_SOURCE" :key="k" :model-value="form.sources.includes(k)" :label="$t(`inventory.settings.sources.kind.${k}`)" @update:model-value="(on: boolean) => (form.sources = flip(form.sources, k, on, SOURCE_KINDS))" /></div>
        </Field>
        <InventoryFieldInput v-if="mayHaveDefault && (!chooses || options.length)" v-model="preset" :field="asDefault" customer="own" />

        <section class="border-t border-line pt-4" aria-labelledby="field-preview">
          <h3 id="field-preview" class="mb-3 text-sm font-semibold text-ink">{{ $t("inventory.settings.fields.preview") }}</h3>
          <InventoryFieldInput v-model="tried" :field="shown" customer="own" :systems="[]" />
        </section>
      </div>
      <div class="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-line bg-raised px-5 py-3">
        <ul v-if="consequences.length" :class="['space-y-1 text-sm', stops ? 'text-danger' : 'text-ink-2']" aria-live="polite"><li v-for="c in consequences" :key="c">{{ c }}</li></ul>
        <ErrorText v-if="error">{{ error }}</ErrorText>
        <div class="flex justify-end gap-2">
          <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
          <Button variant="primary" type="submit" :loading="busy" :disabled="!ready || stops">{{ $t(field ? "app.common.saveChanges" : "inventory.settings.fields.create") }}</Button>
        </div>
      </div>
    </form>
  </Sheet>
</template>
