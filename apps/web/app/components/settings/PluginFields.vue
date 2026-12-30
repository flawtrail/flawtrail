<script setup lang="ts">
import { Button, Select, Switch, TextArea, TextField, toast } from "@flawtrail/ui";

// The settings form of a plugin, from its manifest. Secrets only go in: what
// is stored is never sent back here.
const props = defineProps<{ plugin: PluginDetail }>();
const emit = defineEmits<{ saved: [] }>();

type Value = string | number | boolean | null;
const values = reactive<Record<string, Value>>({});
const secrets = reactive<Record<string, string>>({});
const errors = ref<Record<string, string>>({});
const secret = (f: PluginSetting) => f.type === "secret" || f.type === "secretUrl";
/** Keys aren't filled in: PluginKeys has them. */
const fields = computed(() => props.plugin.fields.filter((f) => f.type !== "keys"));
function reset() {
  for (const f of fields.value) {
    if (secret(f)) secrets[f.key] = "";
    else values[f.key] = props.plugin.settings[f.key] ?? null;
  }
  errors.value = {};
}
watch(() => props.plugin, reset, { immediate: true });

const changed = computed(() => ({
  settings: Object.fromEntries(fields.value.filter((f) => !secret(f) && (values[f.key] ?? "") !== (props.plugin.settings[f.key] ?? "")).map((f) => [f.key, values[f.key] ?? null])),
  secrets: Object.fromEntries(fields.value.filter((f) => secret(f) && secrets[f.key]).map((f) => [f.key, secrets[f.key]!])),
}));
const dirty = computed(() => !!Object.keys(changed.value.settings).length || !!Object.keys(changed.value.secrets).length);
const required = (f: PluginSetting) => "required" in f && f.required;
const label = (f: PluginSetting) => (required(f) ? `${f.label} (required)` : f.label);

/** What stands in for it while nobody fills it in. Only the name of the variable is known here. */
const fromServer = (f: PluginSetting) => (props.plugin.environment[f.key] ? $t("inventory.plugins.fromEnvironment", { name: props.plugin.environment[f.key]! }) : undefined);

const busy = ref(false);
async function send(body: object, done: string) {
  busy.value = true;
  errors.value = {};
  try {
    const { cleared } = await api<{ cleared: string[] }>(`/api/plugins/${props.plugin.id}`, { method: "PATCH", body, quiet: true });
    if (cleared.length) toast.warning(`Type ${cleared.join(" and ")} again`, { description: "The address changed. For security, Flawtrail doesn't send the stored secret to a new address." });
    else toast.success(done);
    emit("saved");
  } catch (e) {
    const key = (e as { data?: { data?: { setting?: string } } }).data?.data?.setting;
    if (key) errors.value = { [key]: errorMessage(e) };
    else toast.error(errorMessage(e));
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form class="flex flex-col gap-4" @submit.prevent="dirty && send(changed, 'Settings saved')">
    <template v-for="f in fields" :key="f.key">
      <div v-if="secret(f)" class="flex items-start gap-2">
        <TextField v-model="secrets[f.key]" type="password" autocomplete="new-password" class="flex-1" :label="label(f)" :placeholder="plugin.secrets[f.key] ? `Stored (${plugin.secrets[f.key]}). Type to replace.` : (fromServer(f) ?? f.placeholder)" :help="f.help ?? 'Stored encrypted. It is never shown again.'" :error="errors[f.key]" />
        <Button v-if="plugin.secrets[f.key]" variant="ghost" class="mt-6.5" :aria-label="`Remove ${f.label}`" @click="send({ secrets: { [f.key]: null } }, `${f.label} removed`)">Remove</Button>
      </div>
      <Switch v-else-if="f.type === 'boolean'" :model-value="!!values[f.key]" :label="f.label" :help="f.help" @update:model-value="(v: boolean) => (values[f.key] = v)" />
      <Select v-else-if="f.type === 'select'" :model-value="String(values[f.key] ?? f.default)" :label="f.label" :help="f.help" :options="f.options" @update:model-value="(v) => (values[f.key] = v ?? null)" />
      <TextArea v-else-if="f.type === 'textarea'" :model-value="String(values[f.key] ?? '')" :label="label(f)" :help="f.help" :placeholder="f.placeholder" :rows="4" autosize @update:model-value="(v) => (values[f.key] = v ?? '')" />
      <TextField
        v-else
        :model-value="(values[f.key] as string | number | null) ?? ''"
        :label="label(f)"
        :help="f.help"
        :placeholder="fromServer(f) ?? f.placeholder ?? (f.type === 'url' ? 'https://' : undefined)"
        :type="f.type === 'number' ? 'number' : 'text'"
        autocomplete="off"
        :error="errors[f.key]"
        @update:model-value="(v) => (values[f.key] = f.type === 'number' ? (v === '' || v === null ? null : Number(v)) : v)"
      />
    </template>
    <div class="flex items-center justify-end gap-2">
      <span v-if="dirty" class="mr-auto text-xs text-muted">Unsaved changes</span>
      <Button v-if="dirty" variant="ghost" @click="reset">Discard</Button>
      <Button type="submit" variant="primary" :loading="busy" :disabled="!dirty">Save settings</Button>
    </div>
  </form>
</template>
