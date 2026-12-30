<script setup lang="ts">
import { Checkbox, Field, Segmented, TextField } from "@flawtrail/ui";
import { OWN_INVENTORY } from "@flawtrail/core/inventory";

// Every customer, or those that are ticked.
const props = defineProps<{ label: string; help?: string; error?: string | null; customers: { id: string; name: string; key: string }[]; /** How "every one of them" is kept: "*" for a source, nothing for findings and engagements. */ all: readonly string[] }>();
const model = defineModel<string[]>({ required: true });
/** Nobody is ticked. Where an empty list is everybody, it has to be something else, or whoever takes away the last one opens it to all. */
const none = () => (props.all.length ? [] : [NOBODY]);
const reach = computed({
  get: () => (model.value.join() === props.all.join() ? "all" : "some"),
  set: (v: "all" | "some") => (model.value = v === "all" ? [...props.all] : none()),
});
/** Those that were ticked when it opened come first. They don't move while somebody ticks. */
const first = new Set(model.value);
const items = computed(() => [{ id: OWN_INVENTORY, name: $t("inventory.side.own"), key: "" }, ...props.customers].sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id))));
const find = ref("");
const shown = computed(() => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  return items.value.filter((c) => words.every((w) => `${c.name} ${c.key}`.toLowerCase().includes(w)));
});
function tick(id: string, on: boolean) {
  const others = model.value.filter((x) => x !== id && x !== NOBODY);
  model.value = on ? [...others, id] : others.length ? others : none();
}
</script>

<template>
  <Field :label="label" :help="help" :error="error">
    <Segmented v-model="reach" :options="[{ label: $t('inventory.settings.everybody'), value: 'all' }, { label: $t('inventory.settings.some'), value: 'some' }]" />
    <div v-if="reach === 'some'" class="mt-1 max-w-md rounded-md border border-line">
      <div v-if="items.length > 6" class="border-b border-line p-2"><TextField v-model="find" icon="search" :placeholder="$t('settings.keys.findCustomer')" :aria-label="$t('settings.keys.findCustomer')" /></div>
      <div class="max-h-64 divide-y divide-line overflow-y-auto">
        <Checkbox v-for="c in shown" :key="c.id" :model-value="model.includes(c.id)" :label="c.name" :help="c.key || undefined" class="px-3 py-2" @update:model-value="(on: boolean) => tick(c.id, on)" />
        <p v-if="!shown.length" class="px-3 py-2.5 text-sm text-muted">{{ $t("settings.keys.noCustomerMatches") }}</p>
      </div>
    </div>
  </Field>
</template>
