<script setup lang="ts">
import { Checkbox, Field, NumberField, Segmented } from "@flawtrail/ui";

// How long the inventory remembers. What goes because of a change is counted before it is saved (pages/settings/inventory.vue).
const history = usePolicyPart("history");
const records = usePolicyPart("records");
const keep = computed(() => (["changes", "months", "all"] as const).map((value) => ({ value, label: $t(`inventory.settings.history.${value}`) })));
</script>

<template>
  <PolicySection part="history" :title="$t('inventory.settings.history.title')" :description="$t('inventory.settings.history.help')">
    <Field :label="$t('inventory.settings.history.keep')"><Segmented v-model="history.keep" :options="keep" /></Field>
    <NumberField v-if="history.keep === 'changes'" v-model="history.changes" :min="1" :max="100000" :precision="0" :label="$t('inventory.settings.history.count')" :help="$t('inventory.settings.history.countHelp')" class="max-w-56" />
    <NumberField v-else-if="history.keep === 'months'" v-model="history.months" :min="1" :max="240" :precision="0" :unit="$t('inventory.settings.months')" :label="$t('inventory.settings.history.age')" :help="$t('inventory.settings.history.ageHelp')" class="max-w-56" />
    <p v-else class="text-sm text-muted">{{ $t("inventory.settings.history.allHelp") }}</p>
  </PolicySection>
  <PolicySection part="records" :title="$t('inventory.settings.records.title')" :description="$t('inventory.settings.records.help')">
    <Checkbox v-model="records.keep" :label="$t('inventory.settings.records.keep')" :help="$t('inventory.settings.records.keepHelp')" />
    <template v-if="records.keep">
      <NumberField v-model="records.maxKb" :min="16" :max="4096" :step="16" :precision="0" unit="kB" :label="$t('inventory.settings.records.max')" :help="$t('inventory.settings.records.maxHelp')" class="max-w-56" />
      <AfterField v-model="records.months" :label="$t('inventory.settings.records.months')" :never="$t('inventory.settings.withAsset')" :after="$t('inventory.settings.deleteAfter')" span="months" :usual="12" :max="240" />
    </template>
  </PolicySection>
</template>
