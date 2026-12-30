<script setup lang="ts">
import { Checkbox, Field, NumberField } from "@flawtrail/ui";

const images = usePolicyPart("images");
const FORMATS = [["png", "PNG"], ["jpeg", "JPEG"], ["webp", "WebP"], ["gif", "GIF"]] as const;
const tick = (f: (typeof FORMATS)[number][0], on: boolean) => (images.value.formats = FORMATS.map(([x]) => x).filter((x) => (x === f ? on : images.value.formats.includes(x))));
</script>

<template>
  <PolicySection part="images" :title="$t('inventory.settings.images.title')" :description="$t('inventory.settings.images.help')">
    <!-- The last one stays: without any, nobody could add a picture, and nobody would know why. -->
    <Field :label="$t('inventory.settings.images.formats')">
      <div class="flex flex-wrap gap-x-5 gap-y-2"><Checkbox v-for="[f, name] in FORMATS" :key="f" :model-value="images.formats.includes(f)" :disabled="images.formats.length === 1 && images.formats[0] === f" :label="name" @update:model-value="(on: boolean) => tick(f, on)" /></div>
    </Field>
    <NumberField v-model="images.maxMb" :min="1" :max="25" :precision="0" unit="MB" :label="$t('inventory.settings.images.max')" class="w-40" />
    <AfterField v-model="images.months" :label="$t('inventory.settings.images.months')" :help="$t('inventory.settings.images.monthsHelp')" :never="$t('inventory.settings.withAsset')" :after="$t('inventory.settings.deleteAfter')" span="months" :usual="12" :max="240" />
    <AfterField v-model="images.originalDays" :label="$t('inventory.settings.images.originalDays')" :help="$t('inventory.settings.images.originalDaysHelp')" :never="$t('inventory.settings.images.originalStays')" :after="$t('inventory.settings.deleteAfter')" span="days" :usual="90" :max="3650" />
    <Checkbox v-model="images.fromSources" :label="$t('inventory.settings.images.fromSources')" :help="$t('inventory.settings.images.fromSourcesHelp')" />
    <Checkbox v-model="images.share" :label="$t('inventory.settings.images.share')" :help="$t('inventory.settings.images.shareHelp')" />
    <Checkbox v-model="images.shareRedactedOnly" :disabled="!images.share" :label="$t('inventory.settings.images.checked')" :help="$t('inventory.settings.images.checkedHelp')" />
    <p class="text-sm text-muted">{{ $t("inventory.settings.images.originals") }} <NuxtLink to="/settings/inventory?tab=access" class="sk-link">{{ $t("inventory.settings.images.whoSees") }}</NuxtLink></p>
  </PolicySection>
</template>
