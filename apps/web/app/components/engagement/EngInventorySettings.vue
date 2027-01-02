<script setup lang="ts">
import { Button, Checkbox, Switch, toast } from "@flawtrail/ui";

// What this engagement gives to the asset inventory: all that the settings allow, or less. Shown only where they allow something.
const props = defineProps<{ engagementId: string; canEdit: boolean; gives: { findings: string; engagement: string; fields: { field: string; label: string }[]; own: { findings: boolean; engagement: boolean; fields: string[] } } }>();
const emit = defineEmits<{ saved: [] }>();
const all = computed(() => props.gives.fields.map((f) => f.field));
const from = () => ({ findings: props.gives.own.findings, engagement: props.gives.own.engagement, fields: props.gives.own.fields.length ? all.value.filter((f) => props.gives.own.fields.includes(f)) : [...all.value] });
const draft = ref(from());
watch(() => props.gives, () => (draft.value = from()));
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(from()));
const some = computed(() => (props.gives.findings !== "off" && draft.value.findings) || (props.gives.engagement !== "off" && draft.value.engagement));
const names = (f: { field: string; label: string }) => (f.field === "software" ? $t("inventory.scope.software") : scopeFieldName(f.field, f.label));
const saving = ref(false);
async function save() {
  saving.value = true;
  try {
    // All of them is what the settings allow, also when they allow more later.
    const fields = draft.value.fields.length === all.value.length ? [] : draft.value.fields;
    await api(`/api/engagements/${props.engagementId}`, { method: "PATCH", body: { gives: { ...draft.value, fields } } });
    toast.success($t("inventory.scope.settings.saved"));
    emit("saved");
  } catch {
    // Said already.
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <SettingsSection :title="$t('inventory.scope.settings.title')" :description="$t('inventory.scope.settings.help')">
    <Switch v-if="gives.findings !== 'off'" v-model="draft.findings" :label="$t('inventory.scope.settings.findings')" :help="$t(gives.findings === 'auto' ? 'inventory.scope.settings.atOnce' : 'inventory.scope.settings.afterReview')" :disabled="!canEdit" />
    <Switch v-if="gives.engagement !== 'off'" v-model="draft.engagement" :label="$t('inventory.scope.settings.scope')" :help="$t(gives.engagement === 'auto' ? 'inventory.scope.settings.atOnceDelivered' : 'inventory.scope.settings.afterReview')" :disabled="!canEdit" />
    <fieldset v-if="some" class="min-w-0">
      <legend class="mb-2 text-sm font-medium text-ink">{{ $t("inventory.settings.gives.fields") }}</legend>
      <div class="flex flex-wrap gap-x-5 gap-y-2"><Checkbox v-for="f in gives.fields" :key="f.field" :model-value="draft.fields.includes(f.field)" :label="names(f)" :disabled="!canEdit" @update:model-value="(on: boolean) => (draft.fields = all.filter((x) => (x === f.field ? on : draft.fields.includes(x))))" /></div>
      <p v-if="!draft.fields.length" class="mt-2 text-xs text-warning" role="alert">{{ $t("inventory.settings.gives.noField") }}</p>
    </fieldset>
    <div v-if="canEdit" class="flex flex-wrap items-center justify-end gap-2">
      <span v-if="dirty" class="mr-auto text-xs text-muted">{{ $t("inventory.scope.settings.unsaved") }}</span>
      <Button v-if="dirty" variant="ghost" size="sm" @click="draft = from()">{{ $t("inventory.scope.settings.discard") }}</Button>
      <Button variant="primary" size="sm" :loading="saving" :disabled="!dirty || (some && !draft.fields.length)" @click="save">{{ $t("inventory.scope.settings.save") }}</Button>
    </div>
  </SettingsSection>
</template>
