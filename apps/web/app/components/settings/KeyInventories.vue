<script setup lang="ts">
// Whose asset inventory a new API key opens. It has nothing to do with the engagements: a key can have one without the other.

const props = defineProps<{
  /** Those to select from. Null: not here yet. */
  choices: InventoryChoices | null;
  /** It can add to them and not read them. */
  blind: boolean;
}>();
const picked = defineModel<string[]>({ required: true });

const items = computed(() => inventoryItems(props.choices));
const reach = computed({ get: () => (picked.value.includes(ALL_INVENTORIES) ? "all" : "some"), set: (v: "all" | "some") => (picked.value = v === "all" ? [ALL_INVENTORIES] : []) });
const REACH = computed(() => [
  { label: $t("settings.keys.allCustomers"), value: "all" as const },
  { label: $t("settings.keys.someCustomers"), value: "some" as const },
]);
const pick = (id: string, on: boolean) => (picked.value = on ? [...picked.value, id] : picked.value.filter((x) => x !== id));
const find = ref("");
const shown = computed(() => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  return items.value.filter((c) => words.every((w) => `${c.name} ${c.key}`.toLowerCase().includes(w)));
});
</script>

<template>
  <fieldset class="flex min-w-0 flex-1 flex-col">
    <legend class="sk-label mb-1.5">{{ $t("settings.keys.inventories") }}</legend>
    <LoadingText v-if="!choices" />
    <!-- Nothing to choose between. -->
    <p v-else-if="items.length < 2" class="text-sm text-ink-2 [overflow-wrap:anywhere]">{{ items[0] ? $t("settings.keys.opensInventory", { whose: inventoriesInWords(inventoriesFrom([items[0].id], choices)) }) : $t("settings.keys.noInventories") }}</p>
    <template v-else>
      <Segmented v-model="reach" full :options="REACH" :aria-label="$t('settings.keys.inventories')" />
      <p v-if="reach === 'all'" class="mt-2.5 text-sm text-ink-2">{{ choices.own ? $t("settings.keys.allCustomersHelp") : $t("settings.keys.allYourCustomersHelp") }}</p>
      <div v-else class="mt-2.5 flex min-h-0 flex-1 flex-col rounded-xl border border-line">
        <div v-if="items.length > 6" class="border-b border-line p-2">
          <TextField v-model="find" icon="search" :placeholder="$t('settings.keys.findCustomer')" :aria-label="$t('settings.keys.findCustomer')" />
        </div>
        <div class="min-h-28 flex-1 divide-y divide-line overflow-y-auto max-sm:max-h-64 sm:basis-0">
          <Checkbox v-for="c in shown" :key="c.id" :model-value="picked.includes(c.id)" :label="c.name" :help="c.key" class="px-3.5 py-2.5" @update:model-value="(on) => pick(c.id, on)" />
          <p v-if="!shown.length" class="px-3.5 py-3 text-sm text-muted">{{ $t("settings.keys.noCustomerMatches") }}</p>
        </div>
      </div>
    </template>
    <p v-if="blind" class="mt-1.5 text-xs text-muted">{{ $t("settings.keys.blind") }}</p>
  </fieldset>
</template>
