<script setup lang="ts">
import { Button, toast } from "@flawtrail/ui";
import { ANY_INVENTORY, type SourceRules } from "@flawtrail/core/inventory";

// On the page of a plugin that looks things up: whose assets it may, and how often it does so by itself. The other rules
// of the source are in the settings of the inventory.
const props = defineProps<{ plugin: { id: string; name: string } }>();
const { data, refresh, error } = await useFetch("/api/inventory/settings/sources", { key: "inventory-settings-sources" });
const source = computed(() => data.value?.items.find((s) => s.plugin === props.plugin.id));
const customers = ref<string[]>([]);
const minutes = ref(0);
function reset() {
  customers.value = [...(source.value?.rules.customers ?? [])];
  minutes.value = source.value?.rules.everyMinutes ?? 0;
}
watch(source, reset, { immediate: true });
const dirty = computed(() => !!source.value && ([...customers.value].sort().join() !== [...source.value.rules.customers].sort().join() || minutes.value !== source.value.rules.everyMinutes));
const busy = ref(false);
async function save() {
  busy.value = true;
  try {
    await api(`/api/inventory/sources/${source.value!.id}/rules`, { method: "PUT", body: { ...(source.value!.rules as SourceRules), customers: customers.value, everyMinutes: minutes.value } });
    toast.success($t("inventory.settings.saved"));
    await refresh();
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <SettingsSection v-if="source" id="assets" :title="$t('inventory.plugins.assets')" :description="$t('inventory.plugins.assetsHelp', { name: plugin.name })">
    <form class="flex flex-col gap-4" @submit.prevent="dirty && save()">
      <WhoseInventories v-model="customers" :all="[ANY_INVENTORY]" :customers="data!.customers.filter((c) => !c.archived || customers.includes(c.id))" :label="$t('inventory.plugins.whose')" :help="customers.length ? undefined : $t('inventory.plugins.nobody', { name: plugin.name })" />
      <PluginSync v-if="source.looks" v-model="minutes" />
      <div class="flex flex-wrap items-center justify-end gap-2">
        <NuxtLink :to="`/settings/inventory?tab=sources&source=${source.id}`" class="sk-link mr-auto min-h-6 text-sm">{{ $t("inventory.plugins.rules") }}</NuxtLink>
        <Button v-if="dirty" variant="ghost" @click="reset">{{ $t("inventory.plugins.discard") }}</Button>
        <Button type="submit" variant="primary" :loading="busy" :disabled="!dirty">{{ $t("app.common.saveChanges") }}</Button>
      </div>
    </form>
  </SettingsSection>
  <LoadFailed v-else-if="error" :title="$t('inventory.plugins.assets')" :again="refresh" />
</template>
