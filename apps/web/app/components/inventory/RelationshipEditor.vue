<script setup lang="ts">
import { Button, Dialog, Select, TextArea, Icon, toast } from "@flawtrail/ui";
import { RELATIONS, type RelationKind } from "@flawtrail/core/inventory";

type End = { id: string; name: string };
const props = defineProps<{ asset: End; customer: string; target?: End; incoming?: boolean }>();
const emit = defineEmits<{ close: []; saved: [id: string] }>();
const other = ref(props.target);
const reversed = ref(!!props.incoming);
const kind = ref<RelationKind>("uses");
const note = ref("");
const busy = ref(false);
const options = computed(() => (["uses", ...RELATIONS.filter(k => k !== "uses")] as const)
  .map(value => ({ value, label: $t(`inventory.graph.edge.${value}`) })));
const from = computed(() => reversed.value ? other.value : props.asset);
const to = computed(() => reversed.value ? props.asset : other.value);
async function save() {
  if (!from.value || !to.value || busy.value) return;
  busy.value = true;
  try {
    const result = await api<{ relationshipId: string; already: boolean }>(`/api/inventory/assets/${props.asset.id}/relationships`, {
      method: "POST", body: { action: "add", from: from.value.id, to: to.value.id, kind: kind.value, note: note.value },
    });
    if (result.already) toast.info($t("inventory.dependencies.exists"));
    else toast.success($t("inventory.dependencies.link_add"));
    emit("saved", result.relationshipId);
  } catch { /* The shared API client shows the error. Keep the draft. */ }
  finally { busy.value = false; }
}
</script>

<template>
  <Dialog open :title="$t('inventory.dependencies.add')" @update:open="!$event && !busy && emit('close')">
    <div class="grid gap-4">
      <div class="flex items-center justify-between gap-2">
        <strong class="min-w-0 truncate text-sm">{{ asset.name }}</strong>
        <Button icon="arrow-left-right" @click="reversed = !reversed">{{ $t("inventory.dependencies.reverse") }}</Button>
      </div>
      <div class="grid gap-1.5">
        <span class="text-xs font-medium text-muted">{{ $t(reversed ? "inventory.dependencies.incoming" : "inventory.dependencies.outgoing") }}</span>
        <div v-if="other" class="flex items-center justify-between gap-2 rounded-md border border-line bg-panel px-3 py-1">
          <span class="min-w-0 truncate text-sm">{{ other.name }}</span>
          <Button square variant="ghost" icon="x" :aria-label="$t('inventory.dependencies.replace')" @click="other = undefined" />
        </div>
        <AssetPicker v-else :customer="customer" :except="[asset.id]" @pick="other = { id: $event.id, name: $event.name || $event.key }" />
      </div>
      <Select v-model="kind" :options="options" :label="$t('inventory.dependencies.relationship')" />
      <div v-if="from && to" aria-live="polite" class="flex flex-wrap items-center justify-center gap-2 rounded-lg bg-accent-soft px-3 py-3 text-center text-sm [overflow-wrap:anywhere]">
        <strong>{{ from.name }}</strong>
        <span class="inline-flex items-center gap-1 text-accent-text">{{ $t(`inventory.graph.edge.${kind}`) }} <Icon name="arrow-right" :size="15" /></span>
        <strong>{{ to.name }}</strong>
      </div>
      <TextArea v-model="note" :rows="2" :label="$t('inventory.dependencies.note')" maxlength="1000" />
      <div class="flex justify-end gap-2">
        <Button variant="ghost" :disabled="busy" @click="emit('close')">{{ $t("inventory.dependencies.cancel") }}</Button>
        <Button variant="primary" icon="link" :loading="busy" :disabled="!other || note.length > 1000" @click="save">{{ $t("inventory.dependencies.add") }}</Button>
      </div>
    </div>
  </Dialog>
</template>
