<script setup lang="ts">
import type { ToolField } from "@flawtrail/plugin-kit";
import { Button, Checkbox, DatePicker, Field, NumberField, Select, TextArea, TextField } from "@flawtrail/ui";

// What a plugin's tool will send, for a person to read and change.
export type Value = string | number | boolean | string[] | null;
const props = defineProps<{ fields: ToolField[]; /** The key of the one that is wrong, and why. */ wrong?: { field: string; message: string } | null; disabled?: boolean }>();
const values = defineModel<Record<string, Value>>({ required: true });
const set = (key: string, value: Value) => (values.value = { ...values.value, [key]: value });
const error = (f: ToolField) => (props.wrong?.field === f.key ? props.wrong.message : null);
const label = (f: ToolField) => (f.optional ? `${f.label} (optional)` : f.label);
const lines = (v: string) => v.split("\n").map((l) => l.trim()).filter(Boolean);
/** Long texts take the room they need, up to a point. */
const rows = (v: Value | undefined) => Math.min(16, Math.max(4, String(v ?? "").split("\n").reduce((n, l) => n + 1 + Math.floor(l.length / 72), 0)));
</script>

<template>
  <div class="flex flex-col gap-4">
    <template v-for="f in fields" :key="f.key">
      <div v-if="f.type === 'text' && f.long" class="relative">
        <TextArea :label="label(f)" :model-value="String(values[f.key] ?? '')" :rows="rows(values[f.key])" :disabled="disabled" :error="error(f)" @update:model-value="set(f.key, $event)" />
        <Button v-if="values[f.key]" size="xs" variant="ghost" icon="copy" class="absolute -top-1 right-0" :aria-label="`Copy ${f.label}`" @click="copyText(String(values[f.key]))">Copy</Button>
      </div>
      <TextField v-else-if="f.type === 'text'" :label="label(f)" :model-value="String(values[f.key] ?? '')" :maxlength="f.max" :disabled="disabled" :error="error(f)" @update:model-value="set(f.key, String($event ?? ''))" />
      <TextArea v-else-if="f.type === 'list'" :label="label(f)" help="One per line." :model-value="((values[f.key] as string[] | null) ?? []).join('\n')" :rows="3" :disabled="disabled" :error="error(f)" @update:model-value="set(f.key, lines($event))" />
      <Select v-else-if="f.type === 'choice'" :label="label(f)" :model-value="String(values[f.key] ?? '')" :options="[...(f.optional ? [{ label: 'None', value: '' }] : []), ...f.options.map((o) => ({ label: o, value: o }))]" :disabled="disabled" :error="error(f)" @update:model-value="set(f.key, $event as string)" />
      <NumberField v-else-if="f.type === 'number'" :label="label(f)" :model-value="(values[f.key] as number | null) ?? null" :min="f.min" :max="f.max" :disabled="disabled" :error="error(f)" @update:model-value="set(f.key, $event)" />
      <Checkbox v-else-if="f.type === 'boolean'" :label="f.label" :model-value="!!values[f.key]" :disabled="disabled" @update:model-value="set(f.key, $event)" />
      <DatePicker v-else-if="f.type === 'date'" :label="label(f)" :model-value="String(values[f.key] ?? '')" :disabled="disabled" :error="error(f)" @update:model-value="set(f.key, $event)" />
    </template>
  </div>
</template>
