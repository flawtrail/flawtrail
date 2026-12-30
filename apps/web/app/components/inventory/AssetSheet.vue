<script setup lang="ts">
import { Button, LoadingText, Select, Sheet, SuggestField, TextField, toast } from "@flawtrail/ui";
import { isPrivate, parseIp, parseNetwork, sameValue, type AssetFieldType, type AssetType } from "@flawtrail/core/inventory";
import type { InputField } from "./InventoryFieldInput.vue";

// Adds an asset, or changes one. What a person fills in here counts until they let go of it, whatever a scan or another
// system says later. So each field says where its value comes from, and only what was changed is sent.
const props = defineProps<{ asset?: AssetDetail; /** Whose it becomes, for a new one. */ customer: string | null; /** What a new one is most likely. */ kind?: AssetType; /** The network it is in, when that is clear from the page. */ network?: string }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [asset: { id: string }] }>();
const { side } = useInventory();
const whose = computed(() => (props.asset ? (props.asset.customer?.id ?? null) : props.customer === "own" ? null : props.customer));

const { data: known, execute } = useFetch("/api/inventory/fields", { query: computed(() => ({ customer: whose.value ?? "own" })), immediate: false, watch: false });
const type = ref<AssetType>("ip");
const value = ref("");
/** Every internal network can have the same address or name in it. On the internet there is one of each. */
const spaces = computed(() => side.value.overview?.spaces ?? []);
const asksNetwork = computed(() => {
  if (props.asset || props.network || spaces.value.length < 2 || type.value === "domain" || type.value === "application") return false;
  const key = type.value === "ip" ? parseIp(value.value)?.key : type.value === "network" ? parseNetwork(value.value)?.first : undefined;
  return !key || isPrivate(key);
});
const chosenNetwork = ref<string | null>(null);
const noNetwork = ref(false);
const tags = ref("");
const values = ref<Record<string, unknown>>({});
const start = ref<Record<string, unknown>>({});
const letGo = ref<string[]>([]);
const reach = reactive({ level: "", via: "" });
const at = useTemplateRef<{ focus: () => void }>("at");
const form = useTemplateRef<HTMLFormElement>("form");
const error = ref("");
const busy = ref(false);

/** The columns that every asset of this kind has, as fields like the others. */
const COLUMNS: Record<string, { type: AssetFieldType; on: AssetType[] }> = {
  name: { type: "text", on: ["host", "application", "device", "network"] },
  hostname: { type: "text", on: ["ip", "host", "device"] },
  system: { type: "system", on: ["ip", "host", "domain", "application", "device", "network"] },
};
/** What a scan usually finds out by itself comes last. */
const FOUND: typeof COLUMNS = {
  os: { type: "text", on: ["ip", "host", "device"] },
  provider: { type: "text", on: ["ip", "domain", "application"] },
  region: { type: "text", on: ["ip"] },
};
const own = (from: typeof COLUMNS) => Object.entries(from).filter(([, c]) => c.on.includes(type.value)).map(([key, c]) => ({ key, label: $t(`inventory.facts.${key as "name"}`), type: c.type, options: [], unit: "", help: "", multiple: false, required: false }));
const fields = computed<InputField[]>(() => [...own(COLUMNS), ...(known.value?.fields ?? []).filter((f) => !f.appliesTo.length || f.appliesTo.includes(type.value)), ...own(FOUND)]);
const isColumn = (key: string) => key in COLUMNS || key in FOUND;
const factOf = (key: string) => props.asset?.facts.find((f) => f.key === key);

watch(open, async (on) => {
  if (!on) return;
  Object.assign(reach, { level: "", via: "" });
  [error.value, value.value, tags.value, letGo.value, chosenNetwork.value, noNetwork.value] = ["", "", "", [], null, false];
  type.value = props.asset?.type ?? props.kind ?? "ip";
  await execute();
  const now: Record<string, unknown> = { name: props.asset?.name ?? "" };
  for (const f of props.asset?.facts ?? []) now[f.key] = f.who ?? (f.key === "system" ? (props.asset!.system?.id ?? null) : f.value);
  // The usual value of a field is shown, not sent: the server fills it in by itself, and then nobody holds it.
  if (!props.asset) for (const f of known.value?.fields ?? []) if (f.preset !== null) now[f.key] = f.preset;
  if (!props.asset && known.value && !known.value.types.includes(type.value)) type.value = known.value.types[0] ?? "ip";
  start.value = now;
  values.value = { ...now };
  // The fields weren't there yet when it opened.
  await nextTick();
  if (!props.asset) at.value?.focus();
});
const blank = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
const changed = (key: string) => !(blank(values.value[key]) && blank(start.value[key])) && !sameValue(values.value[key], start.value[key]);

const sent = (f: InputField) => fieldSent(f, values.value[f.key]);
async function save() {
  error.value = "";
  const custom: Record<string, unknown> = {};
  const hosting: Record<string, unknown> = {};
  const columns: Record<string, unknown> = {};
  for (const f of fields.value) {
    if (!changed(f.key) || letGo.value.includes(f.key)) continue;
    if (f.key === "provider" || f.key === "region") hosting[f.key] = sent(f) ?? "";
    else (isColumn(f.key) ? columns : custom)[f.key] = isColumn(f.key) && f.key !== "system" ? (sent(f) ?? "") : sent(f);
  }
  const set = {
    ...columns,
    ...(Object.keys(hosting).length && { hosting }),
    ...(Object.keys(custom).length && { fields: custom }),
    ...(reach.level && { exposure: [{ level: reach.level, ...(reach.via.trim() && { via: reach.via.trim(), how: "gateway" }) }] }),
  };
  busy.value = true;
  try {
    if (props.asset) {
      if (Object.keys(set).length || letGo.value.length) {
        const r = await api<{ why: string[] }>(`/api/inventory/assets/${props.asset.id}`, { method: "PATCH", body: { revision: props.asset.revision, set, release: letGo.value }, quiet: true });
        if (r.why.length) return void ((error.value = r.why.join(" ")), emit("saved", { id: props.asset.id }));
        toast.success($t("inventory.form.saved"));
      }
      open.value = false;
      emit("saved", { id: props.asset.id });
      return;
    }
    if (!value.value.trim()) return void (error.value = $t("inventory.form.noValue"));
    noNetwork.value = asksNetwork.value && !chosenNetwork.value;
    if (noNetwork.value) {
      // The button is always in sight, and the field can be far above it.
      await nextTick();
      return form.value?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
    }
    const network = asksNetwork.value ? chosenNetwork.value : props.network;
    const made = await api<{ id: string; isNew: boolean }>("/api/inventory/assets", {
      method: "POST", quiet: true,
      body: { customer: props.customer ?? "own", asset: { type: type.value, value: value.value.trim(), ...(network && { network }), ...set, ...(tags.value.trim() && { tags: tags.value.split(",").map((t) => t.trim()).filter(Boolean) }) } },
    });
    toast.success($t(made.isNew ? "inventory.form.added" : "inventory.form.known", { name: value.value.trim() }));
    open.value = false;
    emit("saved", made);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
const example = computed<Record<AssetType, string>>(() => ({ ip: "10.42.16.24", network: "10.42.0.0/16", domain: "portal.example.com", host: "portal-01", application: $t("inventory.form.example.application"), device: $t("inventory.form.example.device") }));
const levels = computed(() => [{ value: "", label: $t(props.asset ? "inventory.form.asItIs" : "inventory.exposure.unknown") }, ...(["exposed", "restricted", "internal"] as const).map((l) => ({ value: l, label: exposureLabel(l), icon: EXPOSURE_LOOK[l].icon }))]);
const heldReach = computed(() => !!props.asset?.exposures.some((e) => e.held));
const flip = (key: string) => (letGo.value = letGo.value.includes(key) ? letGo.value.filter((k) => k !== key) : [...letGo.value, key]);
</script>

<template>
  <Sheet v-model:open="open" :title="asset ? $t('inventory.form.edit', { name: asset.key }) : $t('inventory.list.addAsset')" width-class="w-[min(96vw,480px)]">
    <form id="asset-form" ref="form" class="flex flex-col gap-4 px-5 pt-4 pb-6" @submit.prevent="save">
      <LoadingText v-if="!known">{{ $t("app.filter.loading") }}</LoadingText>
      <template v-else>
        <template v-if="!asset">
          <Select v-model="type" :label="$t('inventory.form.type')" :options="known.types.map((t) => ({ value: t, label: $t(`inventory.types.${t}`) }))" />
          <TextField ref="at" v-model="value" :label="$t(`inventory.form.value.${type}`)" :placeholder="example[type]" input-class="font-mono" />
          <Select v-if="asksNetwork" v-model="chosenNetwork" :label="$t('inventory.list.internalNetwork')" :placeholder="$t('inventory.form.chooseNetwork')" :options="spaces.map((s) => ({ value: s.name, label: s.name }))" :help="$t('inventory.form.networkHelp')" :error="noNetwork && !chosenNetwork ? $t('inventory.form.chooseNetwork') : null" />
        </template>
        <div v-for="f in fields" :key="f.key">
          <SuggestField v-if="f.key === 'provider'" :model-value="String(values.provider ?? '')" :label="f.label" :suggestions="known.providers" @update:model-value="(v: string) => (values.provider = v)" />
          <InventoryFieldInput v-else v-model="values[f.key]" :field="f" :customer="whose" :systems="known.systems" />
          <p v-if="factOf(f.key)?.source" class="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted">
            <span>{{ letGo.includes(f.key) ? $t("inventory.form.willLetGo") : factOf(f.key)!.held ? $t("inventory.asset.byHand") : $t("inventory.form.from", { source: factOf(f.key)!.source }) }}</span>
            <button v-if="factOf(f.key)!.held && othersSay(factOf(f.key)!)" type="button" class="text-accent-text hover:underline" @click="flip(f.key)">{{ $t(letGo.includes(f.key) ? "inventory.form.keepMine" : "inventory.form.letGo") }}</button>
          </p>
        </div>
        <div v-if="!asset">
          <TextField v-model="tags" :label="$t('inventory.facts.tags')" :placeholder="$t('inventory.tags.placeholder')" :help="$t('inventory.form.commas')" />
          <TagOffer v-model="tags" :offered="known.tags" class="mt-2" />
        </div>
        <template v-if="type !== 'network'">
          <Select v-model="reach.level" :label="$t('inventory.list.exposure')" :options="levels" />
          <p v-if="heldReach && !reach.level" class="-mt-3 flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted">
            <span>{{ $t(letGo.includes("exposure") ? "inventory.form.willLetGo" : "inventory.asset.byHand") }}</span>
            <button v-if="asset?.exposures.some((e) => !e.held)" type="button" class="text-accent-text hover:underline" @click="flip('exposure')">{{ $t(letGo.includes("exposure") ? "inventory.form.keepMine" : "inventory.form.letGo") }}</button>
          </p>
          <TextField v-if="reach.level === 'exposed' || reach.level === 'restricted'" v-model="reach.via" :label="$t('inventory.form.via')" :help="$t('inventory.form.viaHelp')" placeholder="portal.example.com" input-class="font-mono" />
        </template>
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <div class="sticky bottom-0 -mx-5 -mb-6 flex justify-end gap-2 border-t border-line bg-raised px-5 py-3">
          <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
          <Button variant="primary" type="submit" :loading="busy">{{ $t(asset ? "inventory.form.save" : "inventory.list.addAsset") }}</Button>
        </div>
      </template>
    </form>
  </Sheet>
</template>
