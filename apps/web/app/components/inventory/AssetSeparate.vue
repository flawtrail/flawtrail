<script setup lang="ts">
import { Button, Checkbox, Dialog, ErrorText, LoadingText, Segmented, Select, TextField, toast } from "@flawtrail/ui";
import type { AssetType } from "@flawtrail/core/inventory";
import type { InternalApi } from "nitropack/types";

// One that turns out to be two: what belongs to the other machine goes to a new asset, or to one that is here.
const props = defineProps<{ asset: AssetDetail; customer: string }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ done: [] }>();
type Parts = InternalApi["/api/inventory/assets/:id/separate"]["get"];
const parts = ref<Parts | null>(null);
const error = ref("");
const busy = ref(false);
const services = ref<string[]>([]);
const names = ref<string[]>([]);
const externals = ref<string[]>([]);
const where = ref<"new" | "here">("new");
const type = ref<AssetType>("ip");
const value = ref("");
const picked = ref<AssetRow | null>(null);
const TYPES = ["ip", "host", "domain", "application", "device"] as const;
watch(open, async (on) => {
  if (!on) return;
  [parts.value, error.value, services.value, names.value, externals.value, where.value, value.value, picked.value] = [null, "", [], [], [], "new", "", null];
  type.value = props.asset.type === "network" ? "ip" : props.asset.type;
  try {
    parts.value = await api<Parts>(`/api/inventory/assets/${props.asset.id}/separate`, { quiet: true });
  } catch (e) {
    error.value = errorMessage(e);
  }
});
const groups = computed(() => (parts.value ? [
  { key: "services" as const, model: services, items: parts.value.services.map((s) => ({ id: s.id, label: [`${s.port}/${s.transport}`, serviceText(s)].filter(Boolean).join(" "), from: s.source })) },
  { key: "names" as const, model: names, items: parts.value.names.map((n) => ({ id: n.name, label: n.name, from: n.source })) },
  { key: "externals" as const, model: externals, items: parts.value.externals.map((e) => ({ id: e.id, label: e.externalId, from: e.source })) },
].filter((g) => g.items.length) : []));
const flip = (list: Ref<string[]>, id: string, on: boolean) => (list.value = on ? [...list.value, id] : list.value.filter((x) => x !== id));
const chosen = computed(() => services.value.length + names.value.length + externals.value.length);
const target = computed(() => (where.value === "here" ? picked.value && { assetId: picked.value.id } : value.value.trim() ? { type: type.value, value: value.value.trim() } : null));
async function separate() {
  if (!target.value || !chosen.value) return;
  busy.value = true;
  error.value = "";
  try {
    const to = await api<{ id: string; name: string; seen: boolean }>(`/api/inventory/assets/${props.asset.id}/separate`, { method: "POST", body: { services: services.value, names: names.value, externals: externals.value, to: target.value }, quiet: true });
    toast.success($t("inventory.merge.separated", { count: chosen.value, name: to.name }), to.seen ? { action: { label: $t("inventory.merge.show"), onClick: () => void navigateTo(`/inventory/${to.id}`) } } : undefined);
    open.value = false;
    emit("done");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" size="md" :title="$t('inventory.merge.separateTitle', { name: asset.key })" :description="$t('inventory.merge.separateHelp')">
    <form id="separate-form" class="flex flex-col gap-5 text-sm" @submit.prevent="separate">
      <LoadingText v-if="!parts && !error">{{ $t("app.filter.loading") }}</LoadingText>
      <template v-else-if="parts">
        <p v-if="!groups.length" class="text-muted">{{ $t("inventory.merge.nothingToSeparate") }}</p>
        <fieldset v-for="g in groups" :key="g.key" class="min-w-0">
          <legend class="mb-1.5 font-medium text-ink">{{ $t(`inventory.merge.separateWhat.${g.key}`) }}</legend>
          <ul class="sk-scroll max-h-52 divide-y divide-line overflow-y-auto rounded-md border border-line">
            <li v-for="i in g.items" :key="i.id" class="flex items-start justify-between gap-3 px-3 py-2"><Checkbox class="min-w-0 [overflow-wrap:anywhere]" :model-value="g.model.value.includes(i.id)" :label="i.label" @update:model-value="(on: boolean) => flip(g.model, i.id, on)" /><span class="shrink-0 text-xs text-muted">{{ i.from }}</span></li>
          </ul>
        </fieldset>
        <fieldset v-if="groups.length" class="flex min-w-0 flex-col gap-3">
          <legend class="mb-1.5 font-medium text-ink">{{ $t("inventory.merge.whereTo") }}</legend>
          <Segmented v-model="where" :aria-label="$t('inventory.merge.whereTo')" :options="[{ value: 'new', label: $t('inventory.merge.toNew') }, { value: 'here', label: $t('inventory.merge.toHere') }]" class="self-start" />
          <div v-if="where === 'new'" class="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <Select v-model="type" :label="$t('inventory.form.type')" :options="TYPES.map((t) => ({ value: t, label: $t(`inventory.types.${t}`) }))" />
            <TextField v-model="value" :label="$t(`inventory.form.value.${type}`)" input-class="font-mono" />
          </div>
          <p v-else-if="picked" class="flex items-center justify-between gap-3 rounded-md border border-line bg-sunken px-3 py-2"><AssetName :asset="picked" /><Button size="xs" variant="ghost" @click="picked = null">{{ $t("inventory.merge.another") }}</Button></p>
          <AssetPicker v-else :customer="customer" :except="[asset.id]" @pick="(a) => (picked = a)" />
        </fieldset>
      </template>
      <ErrorText v-if="error">{{ error }}</ErrorText>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" type="submit" form="separate-form" :loading="busy" :disabled="!target || !chosen">{{ chosen ? $t("inventory.merge.move", { count: chosen }) : $t("inventory.merge.moveNone") }}</Button>
    </template>
  </Dialog>
</template>
