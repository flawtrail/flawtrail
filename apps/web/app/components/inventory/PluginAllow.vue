<script setup lang="ts">
import { Button, Dialog, Segmented } from "@flawtrail/ui";
import { ANY_INVENTORY, OWN_INVENTORY, type SourceRules } from "@flawtrail/core/inventory";
import type { InternalApi } from "nitropack/types";

// Nobody said yet that this plugin may look up the assets of this customer. An administrator can say so right here, and
// then it does what they pressed.
const props = defineProps<{ press: Press | null; customer: { id: string; name: string } | null }>();
const open = defineModel<boolean>("open", { required: true });
const whose = ref<"one" | "all">("one");
const busy = ref(false);
const name = computed(() => props.press?.plugin.name ?? "");
const theirs = computed(() => props.customer?.name ?? $t("inventory.side.own"));
watch(open, (v) => v && (whose.value = "one"));
async function allow() {
  busy.value = true;
  try {
    const { items } = await api<InternalApi["/api/inventory/settings/sources"]["get"]>("/api/inventory/settings/sources");
    const source = items.find((s) => s.plugin === props.press!.plugin.id)!;
    const customers = whose.value === "all" ? [ANY_INVENTORY] : [...new Set([...source.rules.customers, props.customer?.id ?? OWN_INVENTORY])];
    await api(`/api/inventory/sources/${source.id}/rules`, { method: "PUT", body: { ...(source.rules as SourceRules), customers } });
    open.value = false;
    await pressPlugin(props.press!);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" size="sm" :title="$t('inventory.plugins.allowTitle', { name })">
    <p class="text-sm text-ink-2">{{ $t("inventory.plugins.allowHelp", { name, customer: theirs }) }}</p>
    <Segmented v-model="whose" class="mt-4" :aria-label="$t('inventory.plugins.whose')" :options="[{ value: 'one', label: $t('inventory.plugins.only', { customer: theirs }) }, { value: 'all', label: $t('inventory.settings.everybody') }]" />
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" :loading="busy" @click="allow">{{ $t("inventory.plugins.allow") }}</Button>
    </template>
  </Dialog>
</template>
