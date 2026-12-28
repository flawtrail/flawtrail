<script setup lang="ts">
import { FIELD_TYPES, type AskedField, type FieldType } from "@flawtrail/core";
import { Button, Dialog, Select, Switch, TextArea, TextField } from "@flawtrail/ui";

// One field, new or not: the organisation's own (Library, Fields), or one that
// a report theme asks for on every finding.

const props = defineProps<{
  title: string;
  /** Null: a new one. */
  field: AskedField | null;
  /** Keys that others have. */
  taken?: string[];
  keyHelp: string;
  requiredHelp: string;
}>();
const emit = defineEmits<{ save: [field: AskedField]; remove: [] }>();
const open = defineModel<boolean>("open", { required: true });

const form = reactive({ key: "", label: "", type: "text" as FieldType, options: "", required: false, help: "" });
const keyTouched = ref(false);
watch(
  open,
  (on) => {
    if (!on) return;
    const f = props.field;
    keyTouched.value = false;
    Object.assign(form, { key: f?.key ?? "", label: f?.label ?? "", type: f?.type ?? "text", options: f?.options.join("\n") ?? "", required: f?.required ?? false, help: f?.help ?? "" });
  },
  { immediate: true },
);
// The key follows the label until someone edits it.
watch(
  () => form.label,
  (l) => {
    if (!props.field && !keyTouched.value) form.key = fieldKey(l);
  },
);
const options = computed(() => (form.type === "select" ? [...new Set(form.options.split("\n").map((o) => o.trim()).filter(Boolean))] : []));
const optionsError = computed(() => (form.type === "select" && !options.value.length ? "Add at least one option." : null));
const keyError = computed(() => (!props.field && props.taken?.includes(form.key) ? "Another field already uses this key." : null));
const ready = computed(() => !!form.label.trim() && !!form.key && !optionsError.value && !keyError.value);
function save() {
  if (ready.value) emit("save", { key: form.key, label: form.label.trim(), type: form.type, options: options.value, required: form.required, help: form.help.trim() });
}
</script>

<template>
  <Dialog v-model:open="open" :title="title" size="md">
    <form class="flex flex-col gap-4" @submit.prevent="save">
      <div class="grid gap-3 sm:grid-cols-2">
        <TextField v-model="form.label" label="Label" autofocus required />
        <TextField v-model="form.key" label="Key" input-class="font-mono text-xs" :disabled="!!field" :help="field ? 'The key can\'t be changed.' : keyHelp" :error="keyError" @update:model-value="keyTouched = true" />
      </div>
      <Select v-model="form.type" label="Type" :options="FIELD_TYPES.map((t) => ({ label: FIELD_TYPE_LABEL[t], value: t }))" />
      <TextArea v-if="form.type === 'select'" v-model="form.options" label="Options" :rows="4" help="One per line." :error="optionsError" />
      <TextField v-model="form.help" label="Help text" placeholder="Shown under the field" />
      <Switch v-model="form.required" label="Required" :help="requiredHelp" />
      <!-- Enter in a field saves. -->
      <button type="submit" class="hidden" tabindex="-1" aria-hidden="true" />
    </form>
    <template #footer>
      <Button v-if="field" variant="ghost" icon="trash-2" class="mr-auto text-danger" @click="emit('remove')">Remove</Button>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" :disabled="!ready" @click="save">{{ field ? "Save" : "Add field" }}</Button>
    </template>
  </Dialog>
</template>
