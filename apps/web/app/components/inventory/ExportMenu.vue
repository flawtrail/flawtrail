<script setup lang="ts">
import type { ExportFormat } from "@flawtrail/core/inventory";
import { Button, Menu, type MenuEntry } from "@flawtrail/ui";

// Takes assets along as a file: those that were ticked, or all that the list shows.
const props = defineProps<{ target: ExportTarget; tab: "hosts" | "domains" | "applications"; quiet?: boolean }>();
const { busy, save } = useAssetExport();
const entry = (format: ExportFormat, icon: string): MenuEntry => ({ label: $t(`inventory.export.formats.${format}`), description: $t(`inventory.export.about.${format}`), icon, onSelect: () => void save(props.target, format) });
/** Ports and addresses are what hosts have, and an application has no name that a tool can look up. */
const items = computed<MenuEntry[]>(() => [
  entry("csv", "table"),
  ...(props.tab === "hosts" ? [entry("services", "table-properties")] : []),
  entry("json", "braces"),
  ...(props.tab === "applications" ? [] : [{ group: $t("inventory.export.lists") }]),
  ...(props.tab === "hosts" ? [entry("addresses", "network"), entry("ports", "plug"), entry("web", "globe")] : []),
  ...(props.tab === "applications" ? [] : [entry("names", "list")]),
]);
</script>

<template>
  <Menu :items="items" placement="bottom-end" width="w-72">
    <Button size="xs" :variant="quiet ? 'ghost' : undefined" icon="file-down" :loading="!!busy" :class="quiet && 'max-sm:min-h-9'">{{ $t("inventory.export.export") }}</Button>
  </Menu>
</template>
