<script setup lang="ts">
import { Checkbox, Field, Notice, Segmented } from "@flawtrail/ui";
import { ASSET_TYPES, ENGAGEMENT_GIVES, FINDING_GIVES, type AssetType, type Gives } from "@flawtrail/core/inventory";

// What findings, or engagements, may tell the inventory. Both are off until somebody turns them on.
const props = defineProps<{ from: "findings" | "engagements" }>();
const { data, customer } = useInventorySettings();
const gives = usePolicyPart(() => props.from);
const usual = computed(() => data.value.usual[props.from] as Gives);

/** Whether the customer this page is about is one of those the usual settings are for. */
const isFor = (list: readonly string[]) => !customer.value || !list.length || list.includes(customer.value.id);
const mode = computed({
  get: () => (isFor(gives.value.customers) ? gives.value.mode : "off"),
  set: (m: Gives["mode"]) => {
    gives.value.mode = m;
    if (customer.value) gives.value.customers = m === "off" || isFor(usual.value.customers) ? [...usual.value.customers] : [customer.value.id];
  },
});
const modes = computed(() => (["off", "review", "auto"] as const).map((value) => ({ value, label: $t(`inventory.settings.gives.mode.${value}`) })));
const flip = <T extends string>(list: T[], v: T, on: boolean): T[] => (on ? [...list, v] : list.filter((x) => x !== v));

/** Nobody reads the text of a finding, so it can only say a few things. An engagement also has the fields somebody filled in. */
const fields = computed(() => {
  const own = data.value.fields.map((f) => ({ key: f.key, label: f.label }));
  const named = (props.from === "findings" ? FINDING_GIVES : ENGAGEMENT_GIVES).filter((k) => !own.some((f) => f.key === k)).map((k) => ({ key: k as string, label: sourceFieldName(k) }));
  return props.from === "findings" ? named : [...named, ...own];
});
const problem = computed(() => (mode.value === "off" ? null : givesProblem(props.from, gives.value)));
const errorAt = (at: string) => (problem.value?.at === at ? problem.value.say : null);
</script>

<template>
  <PolicySection :part="from" :title="$t(`inventory.settings.gives.${from}.title`)" :description="$t(`inventory.settings.gives.${from}.help`)">
    <Field :label="$t('inventory.settings.gives.mode.label')" :help="$t(mode === 'review' ? `inventory.settings.gives.${from}.review` : `inventory.settings.gives.mode.${mode}Help`)"><Segmented v-model="mode" :options="modes" /></Field>
    <template v-if="mode !== 'off'">
      <Notice v-if="mode === 'auto'">{{ $t("inventory.settings.gives.autoNotice") }}</Notice>
      <WhoseInventories v-if="!customer" v-model="gives.customers" :all="[]" :customers="data.customers" :label="$t('inventory.settings.gives.customers')" :error="errorAt('whose')" />
      <Field v-if="from === 'findings'" :label="$t('inventory.settings.gives.states')" :error="errorAt('states')">
        <div class="flex flex-wrap gap-x-5 gap-y-2"><Checkbox v-for="s in (['ready', 'released'] as const)" :key="s" :model-value="gives.states.includes(s)" :label="$t(`inventory.settings.gives.state.${s}`)" @update:model-value="(on: boolean) => (gives.states = flip(gives.states, s, on))" /></div>
      </Field>
      <Field :label="$t('inventory.settings.gives.types')" :error="errorAt('types')">
        <div class="flex flex-wrap gap-x-5 gap-y-2"><Checkbox v-for="t in ASSET_TYPES" :key="t" :model-value="gives.types.includes(t)" :label="$t(`inventory.settings.types.name.${t}`)" @update:model-value="(on: boolean) => (gives.types = flip<AssetType>(gives.types, t, on))" /></div>
      </Field>
      <Field :label="$t('inventory.settings.gives.fields')" :help="$t(`inventory.settings.gives.${from}.fieldsHelp`)" :error="errorAt('fields')">
        <div class="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-4 gap-y-2"><Checkbox v-for="f in fields" :key="f.key" :model-value="gives.fields.includes(f.key)" :label="f.label" @update:model-value="(on: boolean) => (gives.fields = flip(gives.fields, f.key, on))" /></div>
      </Field>
      <Checkbox v-model="gives.creates" :label="$t('inventory.settings.gives.creates')" :help="$t('inventory.settings.gives.createsHelp')" />
    </template>
  </PolicySection>
</template>
